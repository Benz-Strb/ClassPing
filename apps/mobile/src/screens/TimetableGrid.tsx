import { useMemo, useRef, useState } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { SvgXml } from 'react-native-svg';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { AppIcon } from '../ui/AppIcon';
import { Pressable, Text } from '../ui/primitives';
import { useCover } from '../ui/swipe';
import { themed, useTheme } from '../ui/theme';
import { TopBlur } from '../ui/TopBlur';
import { dayOf, WEEKDAYS, WEEKDAYS_SHORT, weekdayOf } from '../lib/agenda';
import { buildTimetableGrid, roomLabel, weekDays, type TimetableEntry } from '../lib/timetable-grid';
import { useT } from '../lib/preferences';

export function TimetableGrid({ rows, identity }: { rows: TimetableEntry[]; identity?: { fullName: string; studentId: string } }) {
  const t = useT();
  const styles = useStyles();
  const { colors, workspace } = useTheme();
  const grid = useMemo(() => buildTimetableGrid(rows, identity, t), [rows, identity, t]);
  const week = useMemo(() => weekDays(rows), [rows]);
  const svg = useRef<Svg | null>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useCover(open);
  const [previewBounds, setPreviewBounds] = useState({ width: 1, height: 1 });
  const insets = useSafeAreaInsets();
  const [headingHeight, setHeadingHeight] = useState(insets.top + 60);
  const today = weekdayOf(dayOf(Date.now()));
  // รูปสำหรับบันทึกต้องอยู่บนจอถึงจะสร้างได้ ย่อให้พอดีแล้ววางไว้หลังรายการ
  const imageScale = Math.min(previewBounds.width / grid.width, previewBounds.height / grid.height);

  async function download() {
    setExporting(true); setError(null);
    let output: File | null = null;
    let rendered: File | null = null;
    try {
      if (Platform.OS === 'web') {
        const image = new Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(grid.xml)}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = grid.width * 2; canvas.height = grid.height * 2;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('สร้างรูปไม่ได้ กรุณาลองใหม่');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const link = document.createElement('a');
        link.download = 'classping-timetable.png'; link.href = canvas.toDataURL('image/png');
        document.body.appendChild(link); link.click(); link.remove();
      } else {
        if (!await Sharing.isAvailableAsync()) throw new Error('อุปกรณ์นี้ยังไม่รองรับการบันทึกหรือแชร์รูป');
        const base64 = await new Promise<string>((resolve, reject) => {
          if (!svg.current) { reject(new Error('ตารางยังไม่พร้อม กรุณาลองใหม่')); return; }
          const timer = setTimeout(() => reject(new Error('สร้างรูปไม่สำเร็จ กรุณาลองใหม่')), 15000);
          svg.current.toDataURL(value => { clearTimeout(timer); resolve(value); });
        });
        output = new File(Paths.cache, `classping-timetable-${Date.now()}.png`);
        output.write(base64, { encoding: 'base64' });
        // รูปตารางใหญ่ คืนหน่วยความจำก่อนเปิดหน้าต่างแชร์
        const context = ImageManipulator.manipulate(output.uri).resize({ width: grid.width * 2 });
        try {
          const image = await context.renderAsync();
          try { rendered = new File((await image.saveAsync({ format: SaveFormat.PNG })).uri); }
          finally { image.release(); }
        } finally { context.release(); }
        await Sharing.shareAsync(rendered.uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('บันทึกหรือแชร์ตารางเรียน') });
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'บันทึกรูปไม่สำเร็จ กรุณาลองใหม่'); }
    finally {
      for (const file of [output, rendered]) {
        try { if (file?.exists) file.delete(); } catch { /* best effort */ }
      }
      setExporting(false);
    }
  }

  return <>
    <Pressable disabled={!grid.placements.length} onPress={() => { setError(null); setOpen(true); }} style={styles.download}>
      <Text style={styles.link}>{t("ดูทั้งสัปดาห์")}</Text>
    </Pressable>
    <Modal visible={open} animationType="fade" presentationStyle="fullScreen" onRequestClose={() => { if (!exporting) setOpen(false); }}>
      <View style={[styles.viewer, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.preview} onLayout={event => setPreviewBounds({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}>
          <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={[styles.image, { width: grid.width, height: grid.height, transform: [{ scale: imageScale }] }]}>
            <SvgXml xml={grid.xml} override={{ ref: svg, width: grid.width, height: grid.height }} />
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, { paddingTop: headingHeight + 8 }]}>
            <View style={styles.week}>{week.days.map(({ weekday, rows: classes }, index) => <View key={weekday} style={[styles.day, index > 0 && styles.divided]}>
              <View accessible accessibilityRole="header" accessibilityLabel={t(`วัน${WEEKDAYS[weekday]}`)} style={[styles.dayName, weekday === today && styles.today]}><Text maxFontSizeMultiplier={1.2} style={[styles.dayText, weekday === today && styles.todayText]}>{t(WEEKDAYS_SHORT[weekday])}</Text></View>
              <View style={styles.classes}>
                {!classes.length && <Text style={styles.free}>{t('ไม่มีเรียน')}</Text>}
                {classes.map((row, at) => <View key={at}>
                  <Text style={styles.time}>{row.startTime}–{row.endTime}</Text>
                  <Text style={styles.name}>{row.courseName || t('ยังไม่ระบุชื่อวิชา')}</Text>
                  <Text style={styles.muted}>{[row.courseCode, row.section && t(`กลุ่ม ${row.section}`), row.roomName && t(roomLabel(row.roomName))].filter(Boolean).join(' · ')}</Text>
                  {!!row.teacherName && <Text style={styles.muted}>{row.teacherName}</Text>}
                </View>)}
              </View>
            </View>)}</View>
            {week.unplaced.length > 0 && <Text style={styles.muted}>{t(`อีก ${week.unplaced.length} วิชายังไม่มีวันหรือเวลาครบ แก้ได้ที่จัดการตารางเรียนในหน้าบัญชี`)}</Text>}
          </ScrollView>
          <TopBlur solid height={headingHeight} tint={workspace.background} />
          <View onLayout={({ nativeEvent }) => setHeadingHeight(nativeEvent.layout.height)} style={[styles.heading, { paddingTop: insets.top + 12 }]}>
            <Text accessibilityRole="header" style={styles.title}>{t("ตารางเรียนรายสัปดาห์")}</Text>
            <Pressable bare disabled={exporting} accessibilityLabel={t("ปิดตารางเรียน")} style={styles.close} onPress={() => setOpen(false)}><AppIcon name="close" size={22} color={colors.ink} /></Pressable>
          </View>
        </View>
        {error && <Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>}
        <Pressable disabled={exporting} style={styles.primary} onPress={() => void download()}><Text style={styles.primaryText}>{t(exporting ? 'กำลังสร้างรูป…' : 'บันทึกหรือแชร์เป็นรูป')}</Text></Pressable>
      </View>
    </Modal>
  </>;
}

const useStyles = themed(({ colors, workspace, cardSurface }) => StyleSheet.create({
  heading: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { flexShrink: 1, fontSize: 20, lineHeight: 30, fontWeight: '600' },
  download: { minHeight: 48, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surface },
  link: { color: colors.action, fontSize: 14, lineHeight: 24, fontWeight: '500' },
  viewer: { flex: 1, paddingHorizontal: 16, gap: 16, backgroundColor: workspace.background },
  preview: { flex: 1, overflow: 'hidden', marginHorizontal: -16 },
  image: { position: 'absolute', top: 0, left: 0, transformOrigin: 'top left' },
  scroll: { flex: 1, backgroundColor: workspace.background },
  content: { gap: 12, paddingHorizontal: 16, paddingBottom: 12, width: '100%', maxWidth: 800, alignSelf: 'center' },
  week: { ...cardSurface, paddingHorizontal: 16 },
  day: { flexDirection: 'row', gap: 14, paddingVertical: 14 },
  divided: { borderTopWidth: 1, borderColor: colors.border },
  dayName: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontSize: 15, lineHeight: 23, fontWeight: '600' },
  today: { backgroundColor: colors.fill },
  todayText: { color: colors.onAction },
  classes: { flex: 1, minWidth: 0, minHeight: 40, justifyContent: 'center', gap: 14 },
  free: { fontSize: 14, lineHeight: 22, color: colors.muted },
  time: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.action, fontVariant: ['tabular-nums'] },
  name: { fontSize: 16, lineHeight: 26, fontWeight: '500' },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  close: { width: 48, height: 48, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  primary: { minHeight: 52, padding: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill, borderRadius: 12 },
  primaryText: { color: colors.onAction, fontSize: 16, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 14, lineHeight: 24 },
}));
