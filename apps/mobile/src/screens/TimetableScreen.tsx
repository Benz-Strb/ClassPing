import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { BackHandler, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native';
import { buildAgenda, clock, duration, featuredItem, longDate, type AgendaItem } from '../lib/agenda';
import { ApiError, apiGet } from '../lib/api';
import { formatRate } from '../lib/attendance';
import { expireResponses, recall } from '../lib/memory';
import { useT } from '../lib/preferences';
import type { TimetableEntry } from '../lib/timetable-grid';
import type { StudentAttendanceSummary, StudentStudies } from '../lib/types';
import { AppIcon } from '../ui/AppIcon';
import { Band } from '../ui/Band';
import { DayStrip } from '../ui/DayStrip';
import { Reveal, Scene, useDirection } from '../ui/motion';
import { Pressable, ScrollView, Text } from '../ui/primitives';
import { AttendanceMeter, StudySkeleton } from '../ui/StudyFeedback';
import { themed, useTheme } from '../ui/theme';
import { TimetableGrid } from './TimetableGrid';
import { TimetableUpload } from './TimetableUpload';

interface SavedTimetable { rows: TimetableEntry[]; identity: { fullName: string; studentId: string }; expiresAt: string }

// เวลาเดินเองระหว่างเปิดหน้านี้ค้างไว้ คาบถัดไปกับเวลาที่เหลือจะได้ตรง
function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export function TimetableScreen({ active, wide, refreshTick, banner, onOpenCourse, onOpenCourses, onOpenAccount, onImported, uploading, fromAccount, onUpload, onCloseUpload }: {
  active: boolean;
  wide: boolean;
  refreshTick: number;
  banner: ReactNode;
  onOpenCourse: (course: AgendaItem['course']) => void;
  onOpenCourses: () => void;
  onOpenAccount: () => void;
  onImported: () => void;
  uploading: boolean;
  fromAccount: boolean;
  onUpload: () => void;
  onCloseUpload: () => void;
}) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [studies, setStudies] = useState(() => recall<StudentStudies>('/me/studies') ?? null);
  const [saved, setSaved] = useState(() => recall<SavedTimetable | null>('/me/timetable') ?? null);
  const [savedReady, setSavedReady] = useState(() => recall('/me/timetable') !== undefined);
  const [summary, setSummary] = useState(() => recall<StudentAttendanceSummary>('/me/reports/attendance') ?? null);
  const [error, setError] = useState<number | null>(null);
  const [savedError, setSavedError] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [reload, setReload] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [visitedUpload, setVisitedUpload] = useState(false);
  const from = useDirection(uploading ? 1 : 0);
  const now = useNow(active);
  // เปิดแล้วค้างไว้ข้างหลัง ที่แก้อยู่จะได้ไม่หาย
  useEffect(() => { if (uploading) setVisitedUpload(true); }, [uploading]);

  useEffect(() => {
    if (!active) return;
    let current = true;
    setError(null);
    setSavedError(false);
    void Promise.all([
      apiGet<StudentStudies>('/me/studies').then(value => { if (current) setStudies(value); })
        .catch((cause: unknown) => { if (current) setError(cause instanceof ApiError ? cause.status : 0); }),
      apiGet<SavedTimetable | null>('/me/timetable').then(value => { if (current) { setSaved(value); setSavedReady(true); } })
        .catch(() => { if (current) setSavedError(true); }),
      // สถิติเป็นข้อมูลเสริมของหน้านี้ โหลดไม่ได้ก็ไม่ขึ้น ดูแบบเต็มที่หน้ารายวิชา
      apiGet<StudentAttendanceSummary>('/me/reports/attendance').then(value => { if (current) setSummary(value); }).catch(() => {}),
    ]).then(() => { if (current) setPulling(false); });
    return () => { current = false; };
  }, [active, refreshTick, reload]);

  useEffect(() => {
    if (!active || !uploading) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onCloseUpload(); return true; });
    return () => subscription.remove();
  });

  const timetable = saved && Date.parse(saved.expiresAt) > Date.now() ? saved : null;
  const agenda = useMemo(() => studies ? buildAgenda(studies, timetable?.rows ?? []) : [], [studies, timetable]);
  const counts = useMemo(() => agenda.reduce((map, item) => map.set(item.onDate, (map.get(item.onDate) ?? 0) + 1), new Map<string, number>()), [agenda]);
  const today = studies?.from ?? '';
  const day = studies && picked && picked >= studies.from && picked <= studies.to ? picked : today;
  const isToday = day === today;
  const featured = featuredItem(agenda, now);
  const items = agenda.filter(item => item.onDate === day);
  const upcoming = isToday ? items.filter(item => item.end > now && item !== featured) : items;
  const past = isToday ? items.filter(item => item.end <= now) : [];
  const noCourses = !!studies && savedReady && !studies.courses.length && !agenda.length && !timetable;
  const large = fontScale > 1.4;

  const row = (item: AgendaItem, index: number, dimmed = false) => <Pressable key={item.key} still onPress={() => onOpenCourse(item.course)} style={[styles.row, index > 0 && styles.divided, large && styles.stacked]}
    accessibilityLabel={[`${clock(item.start)}–${clock(item.end)}`, item.code, item.name, item.room || t('ยังไม่ระบุห้อง'), item.kind === 'exam' && t('สอบ')].filter(Boolean).join(', ')}>
    <View style={[styles.times, large && styles.timesStacked]}><Text style={[styles.start, dimmed && styles.dimmed]}>{clock(item.start)}</Text><Text style={styles.muted}>{clock(item.end)}</Text></View>
    <View style={styles.details}>
      <Text style={[styles.name, dimmed && styles.dimmed]}>{item.name || item.code}</Text>
      <Text style={styles.muted}>{[item.code, item.room || t('ยังไม่ระบุห้อง')].filter(Boolean).join(' · ')}</Text>
      {item.kind === 'exam' && <Text style={styles.exam}>{t('สอบ')}{item.title ? ` · ${item.title}` : ''}</Text>}
      {'uploaded' in item.course && <Text style={styles.source}>{t('จากตารางที่อัปโหลด')}</Text>}
    </View>
    <AppIcon name="chevron" size={18} color={colors.muted} />
  </Pressable>;

  function schedule(data: StudentStudies) {
    if (noCourses) return <Reveal style={styles.blank}>
      <Text accessibilityRole="header" style={styles.blankTitle}>{t('ยังไม่มีตารางเรียน')}</Text>
      <Text style={styles.muted}>{t('อัปโหลดตารางเทอมนี้ แล้วคาบเรียนจะขึ้นที่นี่')}</Text>
      <Pressable style={styles.primary} onPress={onUpload}><Text style={styles.primaryText}>{t('อัปโหลดตารางเรียน')}</Text></Pressable>
    </Reveal>;
    return <>
      <DayStrip from={data.from} value={day} counts={counts} onChange={setPicked} />
      <View key={day} style={styles.group}>
        {isToday && featured?.onDate !== today && <Reveal><Text style={styles.notice}>{t(items.length ? 'วันนี้เรียนครบแล้ว' : 'วันนี้ไม่มีคาบเรียนหรือสอบ')}</Text></Reveal>}
        {isToday && featured && <Reveal><FeaturedClass item={featured} now={now} today={today} onPress={() => onOpenCourse(featured.course)} /></Reveal>}
        {isToday && !agenda.some(item => item.end > now) && <Text style={styles.notice}>{t('ยังไม่มีคาบใน 7 วันนี้')}</Text>}
        {!isToday && !items.length && <Reveal><Text style={styles.notice}>{t('ไม่มีคาบในวันนี้')}</Text></Reveal>}
        {upcoming.length > 0 && <Reveal order={1} style={styles.list}>{upcoming.map((item, index) => row(item, index))}</Reveal>}
        {past.length > 0 && <Reveal order={2} style={styles.group}><Text accessibilityRole="header" style={styles.pastHeading}>{t('ผ่านไปแล้ว')}</Text><View style={styles.list}>{past.map((item, index) => row(item, index, true))}</View></Reveal>}
      </View>
    </>;
  }

  return <View style={styles.root}>
    <Scene shown={!uploading} from={from}><ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pulling} tintColor={colors.action} onRefresh={() => { expireResponses(); setPulling(true); setReload(value => value + 1); }} />}>
      <Band><View style={styles.heading}>
        <View style={styles.headingText}>
          <Text accessibilityRole="header" style={styles.title}>{t('ตารางเรียน')}</Text>
          {!!day && <Text style={styles.onBand}>{t(longDate(day))}</Text>}
        </View>
        {timetable && <TimetableGrid rows={timetable.rows} identity={timetable.identity} />}
      </View></Band>
      <View style={[styles.columns, wide && styles.columnsWide]}>
        <View style={[styles.group, wide && styles.main]}>
          {error !== null && <View style={styles.feedback}>
            <Text accessibilityRole="alert" style={styles.muted}>{t(error === 403 ? 'บัญชีนี้ยังไม่มีสิทธิ์ดูตารางเรียน' : 'ยังโหลดตารางเรียนไม่ได้ กรุณาลองอีกครั้ง')}</Text>
            <Pressable onPress={error === 403 ? onOpenAccount : () => setReload(value => value + 1)} style={styles.retry}><Text style={styles.link}>{t(error === 403 ? 'ตรวจสอบบัญชี' : 'ลองใหม่')}</Text></Pressable>
          </View>}
          {studies ? schedule(studies) : error === null && <View style={styles.list}><StudySkeleton label={t('กำลังโหลดคาบเรียน')} /></View>}
        </View>
        <View style={[styles.group, wide && styles.side]}>
          {banner}
          {!!summary?.courses.length && <Reveal order={2}><Pressable onPress={onOpenCourses} style={styles.attendance}>
            <View style={styles.attendanceTop}><Text style={styles.attendanceLabel}>{t('อัตราการเข้าเรียนรวม')}</Text><Text style={styles.rate}>{formatRate(summary.summary.counts, summary.summary.attendanceRate)}</Text><AppIcon name="chevron" size={18} color={colors.muted} /></View>
            <AttendanceMeter rate={summary.summary.attendanceRate} confirmed={summary.summary.counts.total - summary.summary.counts.pending} />
          </Pressable></Reveal>}
          {savedError && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.muted}>{t('โหลดตารางเรียนที่บันทึกไม่สำเร็จ')}</Text><Pressable onPress={() => setReload(value => value + 1)} style={styles.retry}><Text style={styles.link}>{t('ลองใหม่')}</Text></Pressable></View>}
        </View>
      </View>
    </ScrollView></Scene>
    {(visitedUpload || uploading) && <Scene shown={uploading} from={from}><ScrollView contentContainerStyle={styles.upload}>
      <Band><Pressable style={styles.back} onPress={onCloseUpload}><AppIcon name="back" size={20} /><Text style={styles.link}>{t(fromAccount ? 'ย้อนกลับไปบัญชี' : 'ย้อนกลับไปตารางเรียน')}</Text></Pressable>
      <Text accessibilityRole="header" style={styles.title}>{t('อัปโหลดตารางเรียน')}</Text></Band>
      <TimetableUpload onImported={onImported} />
    </ScrollView></Scene>}
  </View>;
}

// คาบที่กำลังเรียนหรือคาบถัดไป เป็นจุดเด่นจุดเดียวของหน้า
function FeaturedClass({ item, now, today, onPress }: { item: AgendaItem; now: number; today: string; onPress: () => void }) {
  const t = useT();
  const styles = useStyles();
  const { hero } = useTheme();
  const ongoing = item.start <= now;
  const exam = item.kind === 'exam';
  const label = t(ongoing ? exam ? 'กำลังสอบ' : 'กำลังเรียน' : exam ? 'สอบถัดไป' : 'คาบถัดไป');
  const when = t(ongoing ? `เหลืออีก ${duration(item.end - now)}` : item.onDate === today ? `อีก ${duration(item.start - now)}` : longDate(item.onDate));
  const course = [item.code, item.section && t(`กลุ่ม ${item.section}`), exam && item.title].filter(Boolean).join(' · ');
  // ห้องที่มีแต่เลขต้องมีคำว่าห้องนำ ส่วนชื่อห้องหรือออนไลน์ใช้ตามเดิม
  const room = t(!item.room ? 'ยังไม่ระบุห้อง' : /^\d/.test(item.room) ? `ห้อง ${item.room}` : item.room);
  return <Pressable onPress={onPress} style={styles.hero} accessibilityLabel={[label, when, `${clock(item.start)}–${clock(item.end)}`, course, item.name, room].filter(Boolean).join(', ')}>
    <View style={styles.heroTop}><Text style={styles.heroLabel}>{label}</Text><Text style={styles.heroWhen}>{when}</Text></View>
    <Text maxFontSizeMultiplier={1.5} style={styles.heroTime}>{clock(item.start)} – {clock(item.end)}</Text>
    <View><Text style={styles.heroName}>{item.name || item.code}</Text>{!!course && <Text style={styles.heroCourse}>{course}</Text>}</View>
    {ongoing && <View style={styles.heroTrack}><View style={[styles.heroFill, { width: `${Math.min(100, (now - item.start) / (item.end - item.start) * 100)}%` }]} /></View>}
    <View style={styles.heroRoom}><AppIcon name="pin" size={20} color={hero.ink} /><Text style={styles.heroRoomText}>{room}</Text></View>
    {'uploaded' in item.course && <Text style={styles.heroCourse}>{t('จากตารางที่อัปโหลด')}</Text>}
  </Pressable>;
}

const useStyles = themed(({ colors, typography, cardSurface, hero, workspace }) => StyleSheet.create({
  root: { flex: 1 },
  content: { paddingTop: 18, paddingBottom: 32, gap: 16 },
  upload: { paddingTop: 8, paddingBottom: 32, gap: 28, maxWidth: 800 },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headingText: { flexShrink: 1 },
  title: { ...typography.pageTitle },
  columns: { gap: 16 },
  columnsWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  main: { flex: 3, minWidth: 0 },
  side: { flex: 2, minWidth: 0 },
  group: { gap: 12 },
  notice: { fontSize: 16, lineHeight: 26, color: colors.muted, paddingHorizontal: 4 },
  hero: { gap: 14, padding: 20, borderRadius: 22, backgroundColor: hero.background },
  heroTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, rowGap: 2 },
  heroLabel: { fontSize: 15, lineHeight: 24, fontWeight: '600', color: hero.ink },
  heroWhen: { fontSize: 14, lineHeight: 22, color: hero.muted },
  heroTime: { fontSize: 36, lineHeight: 44, fontWeight: '600', letterSpacing: -0.8, color: hero.ink, fontVariant: ['tabular-nums'] },
  heroName: { fontSize: 20, lineHeight: 31, fontWeight: '500', color: hero.ink },
  heroCourse: { fontSize: 14, lineHeight: 22, color: hero.muted },
  heroTrack: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: hero.track },
  heroFill: { height: '100%', borderRadius: 3, backgroundColor: hero.ink },
  heroRoom: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 14, borderTopWidth: 1, borderColor: hero.track },
  heroRoomText: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: hero.ink },
  list: { ...cardSurface, paddingHorizontal: 16, paddingVertical: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  divided: { borderTopWidth: 1, borderColor: colors.border },
  stacked: { flexWrap: 'wrap' },
  times: { width: 52 },
  timesStacked: { width: '100%', flexDirection: 'row', gap: 12 },
  start: { fontSize: 17, lineHeight: 26, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  details: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 26, fontWeight: '500' },
  dimmed: { color: colors.muted },
  exam: { alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 8, fontSize: 13, lineHeight: 21, fontWeight: '500', color: colors.warning, backgroundColor: colors.warningBg },
  source: { fontSize: 12, lineHeight: 20, color: colors.action },
  pastHeading: { fontSize: 14, lineHeight: 22, color: colors.muted, paddingHorizontal: 4 },
  onBand: { fontSize: 14, lineHeight: 22, color: workspace.onBand },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  attendance: { ...cardSurface, gap: 8, padding: 16 },
  attendanceTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  attendanceLabel: { flex: 1, fontSize: 15, lineHeight: 24 },
  rate: { fontSize: 18, lineHeight: 28, fontWeight: '600', color: colors.action, fontVariant: ['tabular-nums'] },
  feedback: { ...cardSurface, gap: 4, padding: 16 },
  retry: { alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 10, backgroundColor: colors.selected },
  link: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.action },
  blank: { ...cardSurface, gap: 10, padding: 20 },
  blankTitle: { ...typography.sectionTitle },
  primary: { minHeight: 52, marginTop: 6, padding: 12, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  primaryText: { fontSize: 16, fontWeight: '600', color: colors.onAction },
  back: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 12 },
}));
