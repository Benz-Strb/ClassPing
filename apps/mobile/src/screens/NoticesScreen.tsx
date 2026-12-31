import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Animated, Keyboard, RefreshControl, StyleSheet, View } from 'react-native';
import { clock } from '../lib/agenda';
import { errorMessage } from '../lib/errors';
import { recall } from '../lib/memory';
import { byDay, listPath, loadNotices, markSeen, placeOf, type Notice, type NoticeKind } from '../lib/notices';
import { useLang, useT } from '../lib/preferences';
import { AppIcon, type AppIconName } from '../ui/AppIcon';
import { Band } from '../ui/Band';
import { Arrived, Reveal, Scene, SceneDragContext, useChange, useWaited } from '../ui/motion';
import { useNow } from '../ui/now';
import { PageEdge } from '../ui/PageEdge';
import { Pressable, ScrollView, Text } from '../ui/primitives';
import { detailWidth, rowFade, Skeleton, TextBone, times, titleWidth } from '../ui/Skeleton';
import { StackedPage } from '../ui/StackedPage';
import { useBackSwipe } from '../ui/swipe';
import { themed, useTheme } from '../ui/theme';
import { CourseDetail } from './CourseDetail';

const ICONS: Record<NoticeKind, AppIconName> = { checkin: 'check', leave: 'file', class: 'calendar', exam: 'book', exam_tomorrow: 'book' };

// วิชาที่กดจากรายการเปิดซ้อนอยู่ข้างในหน้านี้ ย้อนกลับแล้วจึงอยู่ที่รายการเดิม
export const NoticesScreen = memo(function NoticesScreen({ active, refreshTick, width, inner, onBack, onOpen, onEnrollmentChanged }: {
  active: boolean;
  refreshTick: number;
  width: number;
  // ปิดวิชาที่เปิดอยู่ ว่างคือไม่ได้เปิด
  inner: RefObject<(() => void) | null>;
  onBack: () => void;
  onOpen: (to: 'home' | 'leave') => void;
  onEnrollmentChanged: () => void;
}) {
  const styles = useStyles();
  const [course, setCourse] = useState<{ id: string } | null>(null);
  const change = useChange(course ? 1 : 0);
  const swipe = useBackSwipe({ enabled: !!course, width, page: course, onStart: Keyboard.dismiss, onBack: () => setCourse(null) });
  const [scene] = useState(() => ({ ...swipe.scene, pan: new Animated.Value(0) }));
  useLayoutEffect(() => {
    inner.current = course && swipe.leave;
    return () => { inner.current = null; };
  }, [course, inner, swipe]);
  const open = (notice: Notice) => {
    const to = placeOf(notice);
    if (typeof to === 'string') { onOpen(to); return; }
    swipe.enter();
    setCourse(to);
  };
  return <SceneDragContext.Provider value={scene}><View style={styles.root} {...swipe.handlers}>
    <Scene shown={!course} change={change} layer={!!course && 'under'}><NoticeList active={active} refreshTick={refreshTick} onBack={onBack} onOpen={open} /></Scene>
    {course && <Scene shown change={change} layer="over"><CourseDetail course={course} active={active} refreshTick={refreshTick} onBack={swipe.leave} onReplace={() => {}} onEnrollmentChanged={onEnrollmentChanged} /></Scene>}
    {!!course && <PageEdge drag={swipe.scene.drag} />}
  </View></SceneDragContext.Provider>;
});

function NoticeList({ active, refreshTick, onBack, onOpen }: { active: boolean; refreshTick: number; onBack: () => void; onOpen: (notice: Notice) => void }) {
  const t = useT();
  const lang = useLang();
  const styles = useStyles();
  const { colors } = useTheme();
  const now = useNow(active);
  const [notices, setNotices] = useState(() => recall<Notice[]>(listPath(lang)) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [reload, setReload] = useState(0);
  // เรื่องที่เพิ่งเห็นรอบนี้ยังมีจุดอยู่จนกว่าจะออกจากหน้า
  const fresh = useRef(new Set<string>());

  useEffect(() => {
    if (!active) return;
    let current = true;
    setError(null);
    loadNotices(lang).then((next) => {
      if (!current) return;
      for (const { id, seen } of next) if (!seen) fresh.current.add(id);
      setNotices(next);
      void markSeen(next, lang);
    }).catch((cause: unknown) => {
      if (current) setError(errorMessage(cause, 'โหลดการแจ้งเตือนไม่สำเร็จ'));
    }).finally(() => { if (current) setPulling(false); });
    return () => { current = false; };
  }, [active, lang, refreshTick, reload]);

  const waited = useWaited(!notices);

  const row = (notice: Notice, index: number) => {
    const isNew = fresh.current.has(notice.id);
    const time = clock(Date.parse(notice.at));
    return <Pressable key={notice.id} still onPress={() => onOpen(notice)} style={[styles.row, index > 0 && styles.divided]} accessibilityLabel={[isNew && t('ใหม่'), notice.title, notice.body, time].filter(Boolean).join(', ')}>
      <View style={styles.icon}><AppIcon name={ICONS[notice.kind]} size={20} color={colors.action} /></View>
      <View style={styles.text}>
        <View style={styles.line}><Text style={[styles.title, styles.grow]}>{notice.title}</Text><Text style={styles.time}>{time}</Text></View>
        <View style={styles.line}><Text style={[styles.muted, styles.grow]}>{notice.body}</Text>{isNew && <View style={styles.dot} />}</View>
      </View>
    </Pressable>;
  };

  return <StackedPage title={t('การแจ้งเตือน')} onBack={onBack}>
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pulling} tintColor={colors.action} onRefresh={() => { setPulling(true); setReload(value => value + 1); }} />}>
      <Band />
      {error && <View style={styles.feedback}>
        <Text accessibilityRole="alert" style={styles.muted}>{t(error)}</Text>
        <Pressable style={styles.retry} onPress={() => setReload(value => value + 1)}><Text style={styles.link}>{t('ลองใหม่')}</Text></Pressable>
      </View>}
      {!notices && !error && <NoticesSkeleton />}
      {notices && <Arrived waited={waited}>
        {!notices.length && !error && <View style={styles.blank}>
          <Text accessibilityRole="header" style={styles.blankTitle}>{t('ยังไม่มีการแจ้งเตือน')}</Text>
          <Text style={styles.muted}>{t('ผลเช็กชื่อ ใบลา และคาบที่เปลี่ยนจะขึ้นที่นี่')}</Text>
        </View>}
        {byDay(notices, now).map(({ title, items }, index) => <Reveal key={title} order={index} style={styles.group}>
          <Text accessibilityRole="header" style={styles.day}>{t(title)}</Text>
          <View style={styles.list}>{items.map(row)}</View>
        </Reveal>)}
      </Arrived>}
    </ScrollView>
  </StackedPage>;
}

function NoticesSkeleton() {
  const t = useT();
  const styles = useStyles();
  return <Skeleton label={t('กำลังโหลดการแจ้งเตือน')} style={styles.list}>
    {times(4, index => <View key={index} style={[styles.row, index > 0 && styles.divided, rowFade(index)]}>
      <View style={styles.icon} />
      <View style={styles.text}><TextBone like={styles.title} width={titleWidth(index)} /><TextBone like={styles.muted} width={detailWidth(index)} /></View>
    </View>)}
  </Skeleton>;
}

const useStyles = themed(({ colors, cardSurface, typography, workspace }) => StyleSheet.create({
  root: { flex: 1 },
  content: { paddingBottom: 32, gap: 16, maxWidth: 800 },
  group: { gap: 8 },
  day: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: workspace.onBand, paddingHorizontal: 4 },
  list: { ...cardSurface, paddingHorizontal: 16, paddingVertical: 2 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 14 },
  divided: { borderTopWidth: 1, borderColor: colors.border },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.selected },
  text: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, lineHeight: 24, fontWeight: '500', color: colors.ink },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  line: { flexDirection: 'row', gap: 10 },
  grow: { flex: 1, minWidth: 0 },
  time: { fontSize: 13, lineHeight: 24, color: colors.muted, fontVariant: ['tabular-nums'] },
  dot: { width: 8, height: 8, marginTop: 7, borderRadius: 4, backgroundColor: colors.fill },
  feedback: { ...cardSurface, gap: 4, padding: 16 },
  retry: { alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 10, backgroundColor: colors.selected },
  link: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.action },
  blank: { ...cardSurface, gap: 4, padding: 20 },
  blankTitle: { ...typography.sectionTitle },
}));
