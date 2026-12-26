import { EnrollmentStep } from '../ui/EnrollmentStep';
import { AppIcon } from '../ui/AppIcon';
import { themed, useTheme, themes } from '../ui/theme';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, ScrollView as NativeScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Pressable, Text } from '../ui/primitives';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Svg, { Circle, Path } from 'react-native-svg';
import { errorMessage } from '../lib/errors';
import { ApiError, apiFetch } from '../lib/api';
import { discardCached, uploadPose, verifyIdentity, type CardImage } from '../lib/face';
import { nextShotDelay } from '../lib/enroll-pace';
import type { FaceStatus, Pose } from '../lib/types';
import { useT } from '../lib/preferences';
import { useInsets } from '../ui/screen';

const POSES: Pose[] = ['front', 'left', 'right', 'up', 'down'];

// ปัญหาที่ภาพบัตร สแกนหน้าใหม่ไม่ช่วย ต้องกลับไปเลือกภาพบัตรใหม่
// FACE_ALREADY_ENROLLED สแกนซ้ำก็ได้ผลเดิม จึงกลับไปหน้าเลือกบัตรที่แสดงข้อความและมีปุ่มออกจากระบบ
const CARD_ERRORS = new Set([
  'CARD_INVALID',
  'CARD_UNREADABLE',
  'CARD_NOT_YOURS',
  'CARD_NOT_TODAY',
  'CARD_DATE_MISSING',
  'CARD_NO_FACE',
  'CARD_MULTIPLE_FACES',
  'FACE_ALREADY_ENROLLED',
]);

const HINT: Record<Pose, string> = {
  front: 'มองตรงกล้องเพื่อเทียบกับรูปในบัตร',
  left: 'หันหน้าไปทางซ้าย แล้วค้างไว้',
  right: 'หันหน้าไปทางขวา แล้วค้างไว้',
  up: 'เงยหน้าเล็กน้อย แล้วค้างไว้',
  down: 'ก้มหน้าเล็กน้อย แล้วค้างไว้',
};

// มุมกลางของเส้นโค้งแต่ละทิศ (0 = ขวา หมุนตามเข็ม) ภาพกล้องหน้ากลับซ้ายขวาแล้ว ซ้ายของผู้ใช้จึงอยู่ซ้ายจอ
const ARC_AT: Partial<Record<Pose, number>> = { up: -90, right: 0, down: 90, left: 180 };

// ถ่ายแค่ 1280x720 พอ รูปเต็มจากกล้องใหญ่ ถ่ายและส่งช้า ทำให้ข้อความตามท่าไม่ทัน
const PICTURE_SIZE = '1280x720';

const GREY = 'rgba(255,255,255,0.35)';
const BLUE = themes.light.workspace.cameraActive;
const GREEN = themes.light.workspace.cameraComplete;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function arcPath(c: number, r: number, from: number, to: number) {
  const point = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return `${c + r * Math.cos(rad)} ${c + r * Math.sin(rad)}`;
  };
  return `M ${point(from)} A ${r} ${r} 0 0 1 ${point(to)}`;
}

interface Props {
  done: Pose[];
  // ภาพบัตรที่เลือกไว้ ใช้ตอนสแกนหน้าตรง
  card: CardImage | null;
  onCardRejected: (message: string) => void;
  onComplete: (status: FaceStatus) => void;
  onSignOut: () => void;
}

export function EnrollScreen({
  done: initialDone,
  card,
  onCardRejected,
  onComplete,
  onSignOut,
}: Props) {
  const t = useT();
  const styles = useStyles();
  const { colors, workspace } = useTheme();
  const { top } = useInsets();
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const window = useWindowDimensions();
  const [bounds, setBounds] = useState<{ width: number; height: number } | null>(null);
  const { width, height } = bounds ?? window;
  const [headerHeight, setHeaderHeight] = useState(66);
  const [ready, setReady] = useState(false);
  const [pictureSize, setPictureSize] = useState<string>();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [done, setDone] = useState(initialDone);
  const doneRef = useRef(initialDone);
  const [message, setMessage] = useState<string | null>(null);
  const [stopped, setStopped] = useState<string | null>(null);
  const busy = useRef(false);
  const callbacks = useRef({ card, onCardRejected, onComplete });
  callbacks.current = { card, onCardRejected, onComplete };

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => sub.remove();
  }, []);

  // เปิดสิทธิ์กล้องในการตั้งค่าแล้วกลับมา ต้องถามสถานะใหม่เอง
  const granted = permission?.granted;
  useEffect(() => {
    if (foreground && granted === false) void getPermission();
  }, [foreground]);

  // ถ่ายแล้วส่งตรวจไปเรื่อยๆ ทีละรูป จนครบทุกท่าหรือเจอ error ที่ถ่ายใหม่ไม่ช่วย
  useEffect(() => {
    if (!ready || !foreground || stopped) return;
    let cancelled = false;
    const pause = async (ms: number) => {
      const until = Date.now() + ms;
      while (!cancelled && Date.now() < until) await wait(100);
    };

    (async () => {
      // รอบเก่าที่ยังรอ API อยู่ต้องจบก่อน จะได้ไม่ส่งซ้อนกัน
      while (busy.current) await wait(100);
      let missed = 0;
      while (!cancelled) {
        const pose = POSES.find((p) => !doneRef.current.includes(p));
        if (!pose || !camera.current) return;
        busy.current = true;
        const startedAt = Date.now();
        let shot: string | null = null;
        try {
          // กล้องเพิ่งเปิดหรือเพิ่งเปลี่ยนขนาดรูป ถ่ายครั้งแรกอาจไม่ติด ลองใหม่เองก่อนค่อยบอกผู้ใช้
          const photo = await camera.current.takePictureAsync({ quality: 0.7, shutterSound: false }).catch(() => null);
          shot = photo?.uri ?? null;
          if (cancelled) return;
          if (!photo) {
            missed += 1;
            if (missed >= 3) {
              setStopped('ถ่ายรูปไม่สำเร็จ ลองใหม่อีกครั้ง');
              return;
            }
            await pause(500);
            continue;
          }
          missed = 0;
          const { card: picked } = callbacks.current;
          if (pose === 'front' && !picked) {
            callbacks.current.onCardRejected('ยืนยันตัวตนด้วยบัตรนักศึกษาก่อน');
            return;
          }
          const status =
            pose === 'front' && picked
              ? await verifyIdentity(picked, photo)
              : await uploadPose(pose, photo);
          if (pose === 'front') discardCached(picked?.uri ?? null);
          doneRef.current = status.done;
          setDone(status.done);
          setMessage(null);
          if (status.complete) {
            callbacks.current.onComplete(status);
            return;
          }
          await pause(nextShotDelay(pose, 'passed', Date.now() - startedAt));
        } catch (e) {
          if (cancelled) return;
          if (e instanceof ApiError && (CARD_ERRORS.has(e.code) || e.code === 'IDENTITY_REQUIRED')) {
            callbacks.current.onCardRejected(e.message);
            return;
          }
          // ไฟล์ใหญ่เกินตอนส่งบัตร ส่วนใหญ่เป็นที่ภาพบัตร (รูปหน้าย่อแล้ว)
          if (e instanceof ApiError && e.status === 413 && pose === 'front') {
            callbacks.current.onCardRejected('ภาพบัตรใหญ่เกินไป ใช้ภาพหน้าจอบัตรแทนรูปถ่าย');
            return;
          }
          if (e instanceof ApiError && e.status === 422) {
            setMessage(e.message);
            await pause(nextShotDelay(pose, 'retake', Date.now() - startedAt));
            continue;
          }
          if (e instanceof ApiError && e.status === 429) {
            setMessage(e.message);
            await pause(nextShotDelay(pose, 'rate-limited', 0));
            continue;
          }
          // กลับไปหน้าเข้าสู่ระบบแล้ว
          if (e instanceof ApiError && e.status === 401) return;
          // ลงทะเบียนครบจากเครื่องอื่นไปแล้ว
          if (e instanceof ApiError && e.code === 'ALREADY_ENROLLED') {
            const status = await apiFetch<FaceStatus>('/me/face').catch(() => null);
            if (status) {
              callbacks.current.onComplete(status);
              return;
            }
          }
          setStopped(errorMessage(e, 'ส่งรูปไม่สำเร็จ'));
          return;
        } finally {
          discardCached(shot);
          busy.current = false;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ready, foreground, stopped]);

  // เห็นแถบขั้นตอนต่อเนื่องระหว่างถามสิทธิ์กล้อง
  if (!permission) return <EnrollmentStep current={2} />;

  if (!permission.granted) {
    return (
      <EnrollmentStep current={2} icon="camera" title={t("พร้อมสแกนใบหน้า")} footer={<>
        {permission.canAskAgain ? (
          <Pressable style={styles.primary} onPress={requestPermission}>
            <Text style={styles.primaryText}>{t("อนุญาตใช้กล้อง")}</Text>
          </Pressable>
        ) : (
          <Pressable style={styles.primary} onPress={() => Linking.openSettings()}>
            <Text style={styles.primaryText}>{t("เปิดการตั้งค่า")}</Text>
          </Pressable>
        )}
        <Pressable style={styles.signOut} onPress={onSignOut}>
          <Text style={styles.linkGrey}>{t("ออกจากระบบ")}</Text>
        </Pressable>
      </>}>
        <Text style={styles.body}>{t("ใช้กล้องหน้าสแกน 5 มุม เลือกที่ที่แสงส่องถึงใบหน้า แล้วขยับตามคำแนะนำบนหน้าจอ")}</Text>
      </EnrollmentStep>
    );
  }

  const pose = POSES.find((p) => !done.includes(p));
  const color = (p: Pose) => done.includes(p) ? GREEN : p === pose ? BLUE : GREY;
  const direction = pose && ARC_AT[pose];
  const progress = (
    <View style={styles.top}>
      <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={1.4}>{t("สแกนใบหน้า")}</Text>
      <Text style={styles.progressText} maxFontSizeMultiplier={1.6} accessibilityLiveRegion="polite">{t(`สำเร็จ ${done.length} จาก ${POSES.length} มุม`)}</Text>
    </View>
  );

  // วงกลมกลางจอ พื้นรอบๆ ทำจากขอบหนาๆ ของ View ที่โค้งเป็นวงกลม
  const landscape = width > height;
  const hole = Math.max(96, Math.min(width * (landscape ? 0.4 : 0.7), height * (landscape ? 0.6 : 0.35), 320));
  const cx = landscape ? width * 0.28 : width / 2;
  const cy = landscape ? height / 2 : Math.max(top + headerHeight + 56 + hole / 2, height * 0.36);
  const edge = Math.max(width, height);
  const ring = hole + 80;
  const r = hole / 2 + 12;

  return (
    <View style={styles.root} onLayout={event => setBounds({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}>
      <StatusBar style="light" />
      <CameraView
        ref={camera}
        style={StyleSheet.absoluteFill}
        facing="front"
        pictureSize={pictureSize}
        onCameraReady={async () => {
          const sizes = await camera.current?.getAvailablePictureSizesAsync().catch(() => [] as string[]);
          if (sizes?.includes(PICTURE_SIZE)) setPictureSize(PICTURE_SIZE);
          setReady(true);
        }}
      />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip]}>
        <View
          style={{
            position: 'absolute',
            left: cx - hole / 2 - edge,
            top: cy - hole / 2 - edge,
            width: hole + edge * 2,
            height: hole + edge * 2,
            borderRadius: hole / 2 + edge,
            borderWidth: edge,
            borderColor: workspace.cameraScrim,
          }}
        />
        <Svg
          width={ring}
          height={ring}
          style={{ position: 'absolute', left: cx - ring / 2, top: cy - ring / 2 }}
        >
          <Circle cx={ring / 2} cy={ring / 2} r={r} stroke={pose === 'front' ? BLUE : GREY} strokeWidth={pose === 'front' ? 4 : 2} fill="none" />
          {(Object.keys(ARC_AT) as Pose[]).map((p) => (
            <Path
              key={p}
              d={arcPath(ring / 2, r, ARC_AT[p]! - 30, ARC_AT[p]! + 30)}
              stroke={color(p)}
              strokeWidth={pose === p ? 9 : 5}
              strokeLinecap="round"
              fill="none"
            />
          ))}
          {direction !== undefined && !stopped && (
            <Path
              d="M-6 -7 L1 0 L-6 7"
              transform={`translate(${ring / 2} ${ring / 2}) rotate(${direction}) translate(${r + 20} 0)`}
              stroke={colors.onAction} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" fill="none"
            />
          )}
        </Svg>
      </View>

      {!landscape && <View style={[styles.header, { top: top + 10 }]} onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}>{progress}</View>}
      <NativeScrollView
        style={[styles.bottom, landscape ? { top: top + 8, left: width * 0.56 } : { top: cy + ring / 2 + 6 }]}
        contentContainerStyle={styles.captureActions}
      >
        {landscape && progress}
        <View style={styles.sheet}>
          <Text style={styles.hint} accessibilityLiveRegion="polite">{pose ? t(HINT[pose]) : t('สแกนครบแล้ว')}</Text>
          <View style={styles.poseSteps} accessible accessibilityLabel={t(`สแกนสำเร็จ ${done.length} จาก ${POSES.length} มุม`)}>
            {POSES.map((p, index) => <View key={p} style={styles.poseStep}>
              <View style={[styles.poseTrack, done.includes(p) ? styles.completeTrack : p === pose && styles.currentTrack]} />
              <View style={styles.poseLabel}>{done.includes(p) && <AppIcon name="check" size={14} color={colors.success} />}<Text style={[styles.poseText, done.includes(p) && styles.completeText, p === pose && styles.activePoseText]}>{[t('ตรง'), t('ซ้าย'), t('ขวา'), t('เงย'), t('ก้ม')][index]}</Text></View>
            </View>)}
          </View>
          {stopped ? (
            <>
              <Text accessibilityRole="alert" style={styles.error}>{t(stopped)}</Text>
              <Pressable style={styles.primary} onPress={() => setStopped(null)}>
                <Text style={styles.primaryText}>{t("ลองอีกครั้ง")}</Text>
              </Pressable>
            </>
          ) : (
            <View style={styles.feedback}>
              {!message && pose && <ActivityIndicator size="small" color={colors.action} />}
              <Text style={[styles.message, !!message && styles.notice]} accessibilityLiveRegion="polite">
                {message ? t(message) : (t(!pose ? 'สแกนครบทั้ง 5 มุม' : ready ? 'กำลังสแกน…' : 'กำลังเปิดกล้อง…'))}
              </Text>
            </View>
          )}
        </View>
        <View style={styles.links}>
          {pose === 'front' && card && (
            <Pressable
              style={styles.link}
              onPress={() => onCardRejected('เลือกภาพบัตรใหม่ได้เลย')}
            >
              <Text style={styles.linkLight}>{t("เปลี่ยนภาพบัตร")}</Text>
            </Pressable>
          )}
          <Pressable style={styles.link} onPress={onSignOut}>
            <Text style={styles.linkLight}>{t("ออกจากระบบ")}</Text>
          </Pressable>
        </View>
      </NativeScrollView>
    </View>
  );
}

const useStyles = themed(({ workspace, typography, colors }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: workspace.camera },
  clip: { overflow: 'hidden' },
  header: { position: 'absolute', left: 12, right: 12 },
  top: { alignItems: 'center', gap: 4 },
  title: { color: colors.onAction, fontSize: 24, lineHeight: 34, fontWeight: '600', textAlign: 'center' },
  progressText: { color: '#D5E6F7', fontSize: 14, lineHeight: 22, paddingHorizontal: 14, paddingVertical: 3, borderRadius: 18, backgroundColor: '#243E58' },
  poseSteps: { flexDirection: 'row', gap: 6 },
  poseStep: { flex: 1, gap: 8 },
  poseTrack: { height: 5, borderRadius: 3, backgroundColor: colors.border },
  completeTrack: { backgroundColor: colors.success },
  currentTrack: { backgroundColor: colors.fill },
  completeText: { color: colors.success },
  poseLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: 2 },
  poseText: { color: colors.muted, fontSize: 12, lineHeight: 20, textAlign: 'center' },
  activePoseText: { color: colors.action, fontWeight: '600' },
  hint: { ...typography.sectionTitle, textAlign: 'center' },
  bottom: { position: 'absolute', left: 12, right: 12, bottom: 0 },
  captureActions: { width: '100%', maxWidth: 500, alignSelf: 'center', gap: 10, paddingBottom: 10 },
  sheet: { padding: 16, gap: 12, borderRadius: 24, backgroundColor: colors.surface },
  feedback: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.background, padding: 10, borderRadius: 14 },
  message: { color: colors.action, fontSize: 15, textAlign: 'center' },
  notice: { color: colors.warning },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-evenly' },
  error: { color: colors.danger, backgroundColor: colors.dangerBg, padding: 12, borderRadius: 12, fontSize: 16, textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 24, color: colors.muted },
  primary: { minHeight: 52, justifyContent: 'center', backgroundColor: colors.fill, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 32, alignItems: 'center' },
  primaryText: { color: colors.onAction, fontSize: 16 },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center', padding: 8 },
  signOut: { minHeight: 54, alignItems: 'center', justifyContent: 'center', padding: 8 },
  linkGrey: { color: colors.muted },
  linkLight: { color: colors.onAction, fontSize: 14, lineHeight: 24 },
}));
