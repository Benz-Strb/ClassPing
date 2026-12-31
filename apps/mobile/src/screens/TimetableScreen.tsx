import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native';
import { buildAgenda, clock, dayOf, duration, featuredItem, longDate, weekOf, type AgendaItem } from '../lib/agenda';
import { ApiError, apiGet } from '../lib/api';
import { formatRate, HISTORY_STATUS } from '../lib/attendance';
import { expireResponses, recall, watch } from '../lib/memory';
import { useT } from '../lib/preferences';
import { courseLabel, type TimetableEntry } from '../lib/timetable-grid';
import type { StudentAttendanceSummary, StudentStudies } from '../lib/types';
import { AppIcon } from '../ui/AppIcon';
import { Band } from '../ui/Band';
import { DayStrip } from '../ui/DayStrip';
import { Arrived, Reveal, useWaited } from '../ui/motion';
import { NoticeBell } from '../ui/NoticeBell';
import { useNow } from '../ui/now';
import { Pressable, ScrollView, Text } from '../ui/primitives';
import { ResultChip } from '../ui/ResultChip';
import { Bone, BoneTone, Skeleton, TextBone } from '../ui/Skeleton';
import { AttendanceMeter } from '../ui/StudyFeedback';
import { themed, useTheme } from '../ui/theme';
import { TimetableGrid } from './TimetableGrid';

interface SavedTimetable { rows: TimetableEntry[]; identity: { fullName: string; studentId: string }; expiresAt: string }

export const TimetableScreen = memo(function TimetableScreen({ active, wide, refreshTick, banner, onOpenNotices, onOpenCourse, onOpenCourses, onOpenAccount, onUpload }: {
  active: boolean;
  wide: boolean;
  refreshTick: number;
  banner: ReactNode;
  onOpenNotices: () => void;
  onOpenCourse: (course: AgendaItem['course']) => void;
  onOpenCourses: () => void;
  onOpenAccount: () => void;
  onUpload: () => void;
}) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [studies, setStudies] = useState(() => recall<StudentStudies>('/me/studies') ?? null);
  const [saved, setSaved] = useState(() => recall<SavedTimetable | null>('/me/timetable') ?? null);
  const [savedReady, setSavedReady] = useState(() => recall('/me/timetable') !== undefined);
  const [summary, setSummary] = useState(() => recall<StudentAttendanceSummary>('/me/reports/attendance') ?? null);
  const [summaryFailed, setSummaryFailed] = useState(false);
  const [error, setError] = useState<number | null>(null);
  const [savedError, setSavedError] = useState(false);
  // รู้ผลของตารางที่อัปโหลดแล้ว ไม่ว่าจะโหลดได้หรือไม่
  const [savedSettled, setSavedSettled] = useState(savedReady);
  const [pulling, setPulling] = useState(false);
  const [reload, setReload] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const now = useNow(active);
  const today = dayOf(now);

  useEffect(() => watch('/me/reports/attendance', setSummary), []);
  useEffect(() => {
    if (!active) return;
    let current = true;
    setError(null);
    setSavedError(false);
    void Promise.all([
      apiGet<StudentStudies>('/me/studies').then(value => { if (current) setStudies(value); })
        .catch((cause: unknown) => { if (current) setError(cause instanceof ApiError ? cause.status : 0); }),
      apiGet<SavedTimetable | null>('/me/timetable').then(value => { if (current) { setSaved(value); setSavedReady(true); } })
        .catch(() => { if (current) setSavedError(true); }).finally(() => { if (current) setSavedSettled(true); }),
      // สถิติเป็นข้อมูลเสริมของหน้านี้ โหลดไม่ได้ก็ไม่ขึ้น ดูแบบเต็มที่หน้ารายวิชา
      apiGet<StudentAttendanceSummary>('/me/reports/attendance').then(value => { if (current) setSummary(value); }).catch(() => { if (current) setSummaryFailed(true); }),
    ]).then(() => { if (current) setPulling(false); });
    return () => { current = false; };
    // เปิดค้างข้ามเที่ยงคืน ช่วงวันที่โหลดไว้ต้องเลื่อนตาม
  }, [active, refreshTick, reload, today]);

  const timetable = saved && Date.parse(saved.expiresAt) > Date.now() ? saved : null;
  const agenda = useMemo(() => studies ? buildAgenda(studies, timetable?.rows ?? []) : [], [studies, timetable]);
  const counts = useMemo(() => agenda.reduce((map, item) => map.set(item.onDate, (map.get(item.onDate) ?? 0) + 1), new Map<string, number>()), [agenda]);
  const week = weekOf(today);
  const day = picked && week.includes(picked) ? picked : today;
  // รอครบทั้งสองอย่างก่อน คาบจากตารางที่อัปโหลดจะได้ไม่โผล่แทรกทีหลัง
  const ready = studies && savedSettled;
  const waited = useWaited(!ready);
  const summaryWaited = useWaited(!summary);
  const isToday = day === today;
  const featured = featuredItem(agenda, now);
  const items = agenda.filter(item => item.onDate === day);
  const upcoming = isToday ? items.filter(item => item.end > now && item !== featured) : items;
  const past = isToday ? items.filter(item => item.end <= now) : [];
  const noCourses = !!studies && savedReady && !studies.courses.length && !agenda.length && !timetable;
  const large = fontScale > 1.4;
  const times = useTimesWidth();

  const row = (item: AgendaItem, index: number, dimmed = false) => <Pressable key={item.key} still onPress={() => onOpenCourse(item.course)} style={[styles.row, index > 0 && styles.divided, large && styles.stacked]}
    accessibilityLabel={[`${clock(item.start)}–${clock(item.end)}`, item.code, item.name, item.room || t('ยังไม่ระบุห้อง'), item.kind === 'exam' && t('สอบ'), resultText(item, t)].filter(Boolean).join(', ')}>
    <View style={[styles.times, times, large && styles.timesStacked]}><Text style={[styles.start, dimmed && styles.dimmed]}>{clock(item.start)}</Text><Text style={styles.muted}>{clock(item.end)}</Text></View>
    <View style={styles.details}>
      <Text style={[styles.name, dimmed && styles.dimmed]}>{item.name || item.code}</Text>
      <Text style={styles.muted}>{[item.code, item.room || t('ยังไม่ระบุห้อง')].filter(Boolean).join(', ')}</Text>
      {item.kind === 'exam' && <Text style={styles.exam}>{t('สอบ')}{item.title ? `, ${item.title}` : ''}</Text>}
      {'uploaded' in item.course && <Text style={styles.source}>{t('จากตารางที่อัปโหลด')}</Text>}
      {item.result && <View style={styles.result}><ResultChip {...item.result} /></View>}
    </View>
    <AppIcon name="chevron" size={18} color={colors.muted} />
  </Pressable>;

  function schedule() {
    if (noCourses) return <Reveal style={styles.blank}>
      <Text accessibilityRole="header" style={styles.blankTitle}>{t('ยังไม่มีตารางเรียน')}</Text>
      <Text style={styles.muted}>{t('อัปโหลดตารางเทอมนี้ แล้วคาบเรียนจะขึ้นที่นี่')}</Text>
      <Pressable style={styles.primary} onPress={onUpload}><Text style={styles.primaryText}>{t('อัปโหลดตารางเรียน')}</Text></Pressable>
    </Reveal>;
    return <View key={day} style={styles.group}>
        {isToday && featured?.onDate !== today && <Reveal><Text style={styles.notice}>{t(items.length ? 'วันนี้เรียนครบแล้ว' : 'วันนี้ไม่มีคาบเรียนหรือสอบ')}</Text></Reveal>}
        {isToday && featured && <Reveal><FeaturedClass item={featured} now={now} today={today} onPress={() => onOpenCourse(featured.course)} /></Reveal>}
        {isToday && !agenda.some(item => item.end > now) && <Text style={styles.notice}>{t('ยังไม่มีคาบใน 7 วันนี้')}</Text>}
        {!isToday && !items.length && <Reveal><Text style={styles.notice}>{t('ไม่มีคาบในวันนี้')}</Text></Reveal>}
        {upcoming.length > 0 && <Reveal order={1} style={styles.list}>{upcoming.map((item, index) => row(item, index, day < today))}</Reveal>}
        {past.length > 0 && <Reveal order={2} style={styles.group}><Text accessibilityRole="header" style={styles.pastHeading}>{t('ผ่านไปแล้ว')}</Text><View style={styles.list}>{past.map((item, index) => row(item, index, true))}</View></Reveal>}
      </View>;
  }

  return <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pulling} tintColor={colors.action} onRefresh={() => { expireResponses(); setPulling(true); setReload(value => value + 1); }} />}>
      <Band><View style={styles.heading}>
        <View style={styles.headingText}>
          <Text accessibilityRole="header" style={styles.title}>{t('ตารางเรียน')}</Text>
          <Text style={styles.onBand}>{t(longDate(day))}</Text>
        </View>
        <View style={styles.actions}>
          {timetable && <TimetableGrid rows={timetable.rows} identity={timetable.identity} />}
          <NoticeBell active={active} refreshTick={refreshTick} onPress={onOpenNotices} />
        </View>
      </View></Band>
      <View style={[styles.columns, wide && styles.columnsWide]}>
        <View style={[styles.group, wide && styles.main]}>
          {error !== null && <View style={styles.feedback}>
            <Text accessibilityRole="alert" style={styles.muted}>{t(error === 403 ? 'บัญชีนี้ยังไม่มีสิทธิ์ดูตารางเรียน' : 'ยังโหลดตารางเรียนไม่ได้ ลองใหม่')}</Text>
            <Pressable onPress={error === 403 ? onOpenAccount : () => setReload(value => value + 1)} style={styles.retry}><Text style={styles.link}>{t(error === 403 ? 'ตรวจสอบบัญชี' : 'ลองใหม่')}</Text></Pressable>
          </View>}
          {!(ready && noCourses) && (studies || error === null) && <DayStrip key={week[0]} days={week} today={today} value={day} counts={counts} onChange={setPicked} />}
          {ready ? <Arrived waited={waited}>{schedule()}</Arrived> : error === null && <ScheduleSkeleton />}
        </View>
        {/* คาบแต่ละวันสูงไม่เท่ากัน ส่วนที่อยู่ใต้คาบรอให้คาบขึ้นก่อน จะได้ไม่ถูกดันลง */}
        {(wide || ready || error !== null) && <View style={[styles.group, wide && styles.side]}>
          {banner}
          {!summary && !summaryFailed && error === null && <AttendanceSkeleton />}
          {!!summary?.courses.length && <Arrived waited={summaryWaited}><Reveal order={2}><Pressable onPress={onOpenCourses} style={styles.attendance}>
            <View style={styles.attendanceTop}><Text style={styles.attendanceLabel}>{t('อัตราการเข้าเรียนรวม')}</Text><Text style={styles.rate}>{formatRate(summary.summary.counts, summary.summary.attendanceRate)}</Text><AppIcon name="chevron" size={18} color={colors.muted} /></View>
            <AttendanceMeter rate={summary.summary.attendanceRate} confirmed={summary.summary.counts.total - summary.summary.counts.pending} />
          </Pressable></Reveal></Arrived>}
          {savedError && <View style={styles.feedback}><Text accessibilityRole="alert" style={styles.muted}>{t('โหลดตารางเรียนที่บันทึกไม่สำเร็จ')}</Text><Pressable onPress={() => setReload(value => value + 1)} style={styles.retry}><Text style={styles.link}>{t('ลองใหม่')}</Text></Pressable></View>}
        </View>}
      </View>
  </ScrollView>;
});

const resultText = ({ result }: AgendaItem, t: (text: string) => string) => result && [t(HISTORY_STATUS[result.status]), result.at].filter(Boolean).join(' ');

// การ์ดคาบถัดไปกับคาบที่เหลือ ใช้สไตล์เดียวกับของจริง
function ScheduleSkeleton() {
  const t = useT();
  const styles = useStyles();
  const times = useTimesWidth();
  return <Skeleton label={t('กำลังโหลดคาบเรียน')} style={styles.group}>
    <BoneTone value="hero"><View style={styles.hero}>
      <View style={styles.heroTop}><TextBone like={styles.heroLabel} width={58} /><Bone style={styles.heroWhenBone} /></View>
      <View><TextBone like={styles.heroName} width="68%" /><TextBone like={styles.heroCourse} width="42%" /></View>
      <View style={styles.heroPanel}>
        <View style={styles.heroTimes}>
          <TextBone like={styles.heroTime} width={70} />
          <View style={styles.heroLine}><View style={styles.heroLengthBone}><TextBone like={styles.heroLength} width={36} /></View><View style={styles.heroTrack} /></View>
          <TextBone like={styles.heroTime} width={70} />
        </View>
        <View style={styles.heroRoom}><Bone style={styles.pinBone} /><TextBone like={styles.heroRoomText} width={90} /></View>
      </View>
    </View></BoneTone>
    <View style={styles.list}><View style={styles.row}>
      <View style={[styles.times, times]}><TextBone like={styles.start} width={46} /><TextBone like={styles.muted} width={38} /></View>
      <View style={styles.details}><TextBone like={styles.name} width="72%" /><TextBone like={styles.muted} width="46%" /></View>
    </View></View>
  </Skeleton>;
}

function AttendanceSkeleton() {
  const t = useT();
  const styles = useStyles();
  return <Skeleton label={t('กำลังโหลดสถิติการเข้าเรียน')} style={styles.attendance}>
    <View style={styles.attendanceTop}><Text style={styles.attendanceLabel}>{t('อัตราการเข้าเรียนรวม')}</Text><TextBone like={styles.rate} width={54} /></View>
    <Bone style={styles.meterBone} />
  </Skeleton>;
}

// ช่องเวลากว้างตามขนาดตัวหนังสือของเครื่อง เวลาจะได้ไม่ตกบรรทัด
function useTimesWidth() {
  return { width: 52 * Math.max(1, useWindowDimensions().fontScale) };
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
  const course = [t(courseLabel(item.code, item.section)), exam && item.title].filter(Boolean).join(', ');
  // ห้องที่มีแต่เลขต้องมีคำว่าห้องนำ ส่วนชื่อห้องหรือออนไลน์ใช้ตามเดิม
  const room = t(!item.room ? 'ยังไม่ระบุห้อง' : /^\d/.test(item.room) ? `ห้อง ${item.room}` : item.room);
  const passed = ongoing ? Math.min(100, (now - item.start) / (item.end - item.start) * 100) : 0;
  return <Pressable onPress={onPress} style={styles.hero} accessibilityLabel={[label, when, `${clock(item.start)}–${clock(item.end)}`, course, item.name, room, resultText(item, t)].filter(Boolean).join(', ')}>
    <View style={styles.heroTop}><Text style={styles.heroLabel}>{label}</Text><Text style={styles.heroWhen}>{when}</Text></View>
    <View><Text style={styles.heroName}>{item.name || item.code}</Text>{!!course && <Text style={styles.heroCourse}>{course}</Text>}
      {'uploaded' in item.course && <Text style={styles.heroCourse}>{t('จากตารางที่อัปโหลด')}</Text>}</View>
    <View style={styles.heroPanel}>
      <View style={styles.heroTimes}>
        <Text maxFontSizeMultiplier={1.3} style={styles.heroTime}>{clock(item.start)}</Text>
        <View style={styles.heroLine}>
          <Text maxFontSizeMultiplier={1.3} style={styles.heroLength}>{t(duration(item.end - item.start))}</Text>
          <View style={styles.heroTrack}><View style={[styles.heroFill, { width: `${passed}%` }]} /><View style={[styles.heroDot, { left: `${passed}%` }]} /></View>
        </View>
        <Text maxFontSizeMultiplier={1.3} style={styles.heroTime}>{clock(item.end)}</Text>
      </View>
      <View style={styles.heroRoom}><AppIcon name="pin" size={20} color={hero.accent} /><Text style={styles.heroRoomText}>{room}</Text>{item.result && <ResultChip {...item.result} />}<AppIcon name="chevron" size={18} color={hero.muted} /></View>
    </View>
  </Pressable>;
}

const useStyles = themed(({ colors, typography, cardSurface, hero, workspace }) => StyleSheet.create({
  content: { paddingTop: 18, paddingBottom: 32, gap: 16 },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headingText: { flexShrink: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { ...typography.pageTitle },
  columns: { gap: 16 },
  columnsWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  main: { flex: 3, minWidth: 0 },
  side: { flex: 2, minWidth: 0 },
  group: { gap: 12 },
  notice: { fontSize: 16, lineHeight: 26, color: colors.muted, paddingHorizontal: 4 },
  // การ์ดฟ้า ข้างในเป็นแผ่นเวลาและห้อง เส้นระหว่างเวลาเดินตามคาบที่กำลังเรียน
  hero: { gap: 14, padding: 8, paddingTop: 16, borderRadius: 24, backgroundColor: hero.background },
  heroTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, rowGap: 4, paddingHorizontal: 10 },
  heroLabel: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: hero.muted },
  heroWhen: { paddingHorizontal: 12, paddingVertical: 3, borderRadius: 14, overflow: 'hidden', fontSize: 14, lineHeight: 22, fontWeight: '600', color: hero.ink, backgroundColor: hero.panel },
  heroName: { paddingHorizontal: 10, fontSize: 24, lineHeight: 35, fontWeight: '600', color: hero.ink },
  heroCourse: { paddingHorizontal: 10, fontSize: 14, lineHeight: 22, color: hero.muted },
  heroPanel: { paddingHorizontal: 16, borderRadius: 16, backgroundColor: hero.panel },
  heroTimes: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 12, paddingBottom: 10 },
  heroTime: { fontSize: 26, lineHeight: 38, fontWeight: '600', letterSpacing: -0.5, color: hero.ink, fontVariant: ['tabular-nums'] },
  heroLine: { flex: 1, minWidth: 0, gap: 5, paddingBottom: 14 },
  heroLength: { fontSize: 12, lineHeight: 18, textAlign: 'center', color: hero.muted },
  heroTrack: { height: 4, borderRadius: 2, backgroundColor: hero.track },
  heroFill: { height: '100%', borderRadius: 2, backgroundColor: hero.accent },
  heroDot: { position: 'absolute', top: -4, width: 12, height: 12, marginLeft: -6, borderRadius: 6, borderWidth: 3, borderColor: hero.accent, backgroundColor: hero.panel },
  heroRoom: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, borderTopWidth: 1, borderColor: hero.track },
  heroRoomText: { flex: 1, fontSize: 17, lineHeight: 27, fontWeight: '600', color: hero.ink },
  heroWhenBone: { width: 96, height: 28, borderRadius: 14 },
  heroLengthBone: { alignItems: 'center' },
  pinBone: { width: 20, height: 20, borderRadius: 10 },
  meterBone: { height: 8, borderRadius: 4 },
  list: { ...cardSurface, paddingHorizontal: 16, paddingVertical: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 },
  divided: { borderTopWidth: 1, borderColor: colors.border },
  stacked: { flexWrap: 'wrap' },
  times: { flexShrink: 0 },
  timesStacked: { width: '100%', flexDirection: 'row', gap: 12 },
  start: { fontSize: 17, lineHeight: 26, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  details: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 26, fontWeight: '500' },
  dimmed: { color: colors.muted },
  exam: { alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 8, fontSize: 13, lineHeight: 21, fontWeight: '500', color: colors.warning, backgroundColor: colors.warningBg },
  result: { flexDirection: 'row', marginTop: 6 },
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
}));
