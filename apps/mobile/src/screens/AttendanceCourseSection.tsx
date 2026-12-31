import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, StyleSheet, View } from 'react-native';
import { errorMessage } from '../lib/errors';
import { clock, monthTitle, shortDate, weekdayOf, WEEKDAYS_SHORT } from '../lib/agenda';
import { apiGet } from '../lib/api';
import { byMonth, filterHistory, formatDays, formatOutOfRoom, HISTORY_STATUS, nextSessions, NO_HISTORY_FILTER, sameResult, startedSessions, type AttendedSession, type HistoryFilter } from '../lib/attendance';
import { expireResponses, recall } from '../lib/memory';
import { useT } from '../lib/preferences';
import { roomLabel } from '../lib/timetable-grid';
import type { AttendanceCounts, Missed, StudentAttendanceSummary } from '../lib/types';
import { AppIcon } from '../ui/AppIcon';
import { Filterable, FilterableSkeleton, type FilterGroup } from '../ui/FilterSheet';
import { MonthCalendar } from '../ui/MonthCalendar';
import { Fold } from '../ui/Fold';
import { Arrived, Reveal, useSlide, useWaited } from '../ui/motion';
import { useNow } from '../ui/now';
import { Pressable, Text } from '../ui/primitives';
import { Bone, rowFade, Skeleton, TextBone, times } from '../ui/Skeleton';
import { ResultChip } from '../ui/ResultChip';
import { AttendanceOverview, AttendanceOverviewSkeleton } from '../ui/StudyFeedback';
import { themed, useTheme } from '../ui/theme';

interface CourseAttendance {
  student: {
    counts: AttendanceCounts;
    attendanceRate: number;
    outOfRoomSeconds?: number;
    missed?: Missed | null;
    sessions: AttendedSession[];
  };
}

const SUMMARY = '/me/reports/attendance';
const listed = (courseId: string) => recall<StudentAttendanceSummary>(SUMMARY)?.courses.find(({ course }) => course.id === courseId);

// คาบล่าสุดที่เห็นก่อนกดดูทั้งหมด
const RECENT = 6;

// quiet: หน้าที่ครอบอยู่บอกไปแล้วว่าโหลดไม่ได้ ไม่ต้องบอกซ้ำ
export function AttendanceCourseSection({ courseId, active, refreshTick = 0, quiet = false }: { courseId: string; active: boolean; refreshTick?: number; quiet?: boolean }) {
  const t = useT();
  const styles = useStyles();
  const [reload, setReload] = useState(0);
  const path = `/me/reports/attendance/${encodeURIComponent(courseId)}?kind=all`;
  const [data, setData] = useState<CourseAttendance | null>(() => recall<CourseAttendance>(path) ?? null);
  const [error, setError] = useState<string | null>(null);
  const waited = useWaited(!data);
  const shown = useRef(path);
  const now = useNow(active);

  useEffect(() => {
    let current = true;
    // โหลดซ้ำวิชาเดิมไม่ต้องล้างจอ
    setData(last => recall<CourseAttendance>(path) ?? (shown.current === path ? last : null));
    shown.current = path;
    setError(null);
    apiGet<CourseAttendance>(path)
      .then(result => {
        if (!current) return;
        setData(result);
        // อาจารย์แก้ผลหลังหน้ารวมโหลดไปแล้ว โหลดหน้ารวมใหม่ด้วย กดกลับไปตัวเลขจะได้ตรงกัน
        const row = listed(courseId);
        if (row && !sameResult(row, result.student)) { expireResponses(SUMMARY); apiGet(SUMMARY).catch(() => {}); }
      })
      .catch((cause: unknown) => { if (current) setError(errorMessage(cause, 'โหลดรายละเอียดไม่สำเร็จ')); });
    return () => { current = false; };
  }, [courseId, path, reload, refreshTick]);

  const refresh = () => { expireResponses(); setReload(value => value + 1); };
  const student = data?.student;
  // หน้ารายวิชารู้แล้วว่าวิชานี้จำกัดหรือไม่ เผื่อที่ไว้ตั้งแต่ตอนโหลด
  const limited = !!listed(courseId)?.missed;

  return <View style={styles.root}>
    {error && !quiet && <View style={styles.error}><Text accessibilityRole="alert" style={styles.errorText}>{t(error)}</Text><Pressable style={styles.textButton} onPress={refresh}><Text style={styles.link}>{t('ลองใหม่')}</Text></Pressable></View>}
    {!student && !error && <><AttendanceOverviewSkeleton label="อัตราเข้าเรียน" limited={limited} /><NextSkeleton /></>}
    {student && <Arrived waited={waited}><Reveal><AttendanceOverview label="อัตราเข้าเรียน" counts={student.counts} rate={student.attendanceRate} outOfRoomSeconds={student.outOfRoomSeconds} missed={student.missed} /></Reveal><Next sessions={student.sessions} now={now} /></Arrived>}
    {student ? <Arrived waited={waited}><History sessions={student.sessions} now={now} onRefresh={refresh} /></Arrived> : !error && <HistorySkeleton />}
  </View>;
}

// คาบอื่นๆ ดูได้ที่ตารางเรียนในหน้าแรก ส่วนสอบบอกล่วงหน้าไว้เลย
function Next({ sessions, now }: { sessions: AttendedSession[]; now: number }) {
  const styles = useStyles();
  const next = nextSessions(sessions, now);
  if (!next.length) return null;
  return <Reveal order={1}><View style={styles.list}>{next.map((session, index) => <NextRow key={session.sessionId} session={session} now={now} divided={index > 0} />)}</View></Reveal>;
}

function NextRow({ session, now, divided }: { session: AttendedSession; now: number; divided: boolean }) {
  const t = useT();
  const styles = useStyles();
  // ใช้คำเดียวกับการ์ดในหน้าแรก
  const exam = session.kind === 'exam';
  const label = Date.parse(session.startsAt) <= now ? exam ? 'กำลังสอบ' : 'กำลังเรียน' : exam ? 'สอบถัดไป' : 'คาบถัดไป';
  const about = [t(session.roomName ? roomLabel(session.roomName) : 'ยังไม่ระบุห้อง'), session.title].filter(Boolean).join(', ');
  return <View accessible style={[styles.next, divided && styles.divided]}>
    <Text style={styles.nextLabel}>{t(label)}</Text>
    <View style={styles.nextText}><Text style={[styles.time, styles.nextLine]}>{`${t(shortDate(session.onDate))}, ${clock(Date.parse(session.startsAt))}–${clock(Date.parse(session.endsAt))}`}</Text><Text style={[styles.muted, styles.nextLine]}>{about}</Text></View>
  </View>;
}

function NextSkeleton() {
  const t = useT();
  const styles = useStyles();
  return <Skeleton label={t('กำลังโหลดคาบเรียน')} style={[styles.list, styles.next]}>
    <Text style={styles.nextLabel}>{t('คาบถัดไป')}</Text><View style={styles.nextText}><TextBone like={styles.time} width={160} /><TextBone like={styles.muted} width={84} /></View>
  </Skeleton>;
}

function History({ sessions: term, now, onRefresh }: { sessions: AttendedSession[]; now: number; onRefresh: () => void }) {
  const t = useT();
  const styles = useStyles();
  const [filter, setFilter] = useState<HistoryFilter>(NO_HISTORY_FILTER);
  const [all, setAll] = useState(false);
  const sessions = useMemo(() => startedSessions(term, now), [now, term]);

  const found = useMemo(() => filterHistory(sessions, filter), [filter, sessions]);
  const kinds = new Set(sessions.map(({ kind }) => kind));
  const groups = (draft: HistoryFilter, pick: (next: Partial<HistoryFilter>) => void): FilterGroup<HistoryFilter>[] => {
    // วันที่มีวงกลมคือวันที่มีคาบตามผลและประเภทที่เลือกอยู่
    const marks = new Map<string, number>();
    for (const { onDate } of filterHistory(sessions, { ...draft, days: null })) marks.set(onDate, (marks.get(onDate) ?? 0) + 1);
    return [
      {
        key: 'status', label: t('ผลเข้าเรียน'), empty: t('ทุกผล'),
        options: Object.entries(HISTORY_STATUS).filter(([key]) => sessions.some(({ status }) => status === key)).map(([value, label]) => ({ value, label: t(label) })),
      },
      // มีแต่คาบเรียนก็ไม่ต้องกรองประเภท
      ...(kinds.size > 1 ? [{
        key: 'kind' as const, label: t('ประเภทคาบ'), empty: t('ทุกประเภท'),
        options: [{ value: 'class', label: t('คาบเรียน') }, { value: 'exam', label: t('คาบสอบ') }],
      }] : []),
      {
        key: 'days', label: t('วันที่ของคาบ'), text: draft.days ? t(formatDays(draft.days)) : '',
        calendar: marks.size > 0 || draft.days
          ? <MonthCalendar countLabel={count => `${count} คาบ`} value={draft.days} marks={marks} onChange={days => pick({ days })} />
          : <Text style={styles.muted}>{t('ไม่มีคาบตามที่เลือก')}</Text>,
      },
    ];
  };
  const filtered = Object.values(filter).some(value => value !== null);
  const short = !all && !filtered && found.length > RECENT;

  return <>
    {sessions.length > 0 ? <Filterable title={t('ประวัติเข้าเรียน')} value={filter} cleared={NO_HISTORY_FILTER} groups={groups} onApply={setFilter}
      count={draft => filterHistory(sessions, draft).length} show={count => t(`ดู ${count} คาบ`)} none={t('ไม่มีคาบตามที่เลือก')} />
      : <Text accessibilityRole="header" style={[styles.heading, styles.top]}>{t('ประวัติเข้าเรียน')}</Text>}
    {found.length === 0 && <Text style={styles.empty}>{t(sessions.length ? 'ไม่มีคาบตามที่เลือก' : 'ยังไม่มีคาบที่เริ่มเรียนแล้ว')}</Text>}
    {byMonth(short ? found.slice(0, RECENT) : found).map(({ month, sessions: inMonth }, index) => <Reveal key={month} order={index} style={styles.month}>
      <Text style={styles.monthTitle}>{t(monthTitle(month))}</Text>
      <View style={styles.list}>{inMonth.map((session, at) => <HistoryRow key={session.sessionId} before={inMonth[at - 1]?.onDate} session={session} onRefresh={onRefresh} />)}</View>
    </Reveal>)}
    {short && <Pressable onPress={() => setAll(true)} style={styles.more}><Text style={styles.link}>{t(`ดูทั้งหมด ${found.length} คาบ`)}</Text></Pressable>}
  </>;
}

// เห็นแค่วัน เวลา และผล กดแล้วค่อยเปิดรายละเอียด before คือวันของแถวบน วันเดียวกันไม่ต้องเขียนวันซ้ำ
function HistoryRow({ session, before, onRefresh }: { session: AttendedSession; before?: string; onRefresh: () => void }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [lost, setLost] = useState(false);
  const turn = useSlide(open ? 1 : 0);
  useEffect(() => { setLost(false); }, [session.imageUrl]);
  const day = t(shortDate(session.onDate));
  const status = t(HISTORY_STATUS[session.status]);
  const out = formatOutOfRoom(session.outOfRoomSeconds ?? 0);
  const time = `${clock(Date.parse(session.startsAt))}–${clock(Date.parse(session.endsAt))}`;
  const note = [session.kind === 'exam' && t('สอบ'), out && t(out)].filter(Boolean).join(', ');
  const when = [time, note].filter(Boolean).join(', ');
  const details = [
    [t('หัวข้อ'), session.title],
    [t('ห้องเรียน'), session.roomName],
    [t('กล้องเห็นครั้งแรก'), session.firstSeenAt && clock(Date.parse(session.firstSeenAt))],
  ].filter((line): line is [string, string] => !!line[1]);
  const hasMore = details.length > 0 || !!session.imageUrl;
  const summary = <>
    <View style={styles.date}>{before !== session.onDate && <><Text maxFontSizeMultiplier={1.3} style={styles.dateNumber}>{Number(session.onDate.slice(8))}</Text><Text maxFontSizeMultiplier={1.3} style={styles.dateName}>{t(WEEKDAYS_SHORT[weekdayOf(session.onDate)])}</Text></>}</View>
    <View style={styles.rowText}><Text style={styles.time}>{time}</Text>{!!note && <Text style={styles.muted}>{note}</Text>}</View>
    <ResultChip status={session.status} />
    {hasMore ? <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['90deg', '270deg'] }) }] }}><AppIcon name="chevron" size={18} color={colors.muted} /></Animated.View> : <View style={styles.noChevron} />}
  </>;
  return <View style={before !== undefined && before !== session.onDate && styles.divided}>
    {hasMore
      ? <Pressable still accessibilityState={{ expanded: open }} accessibilityLabel={[day, when, status].join(', ')} onPress={() => setOpen(!open)} style={styles.row}>{summary}</Pressable>
      : <View accessible accessibilityLabel={[day, when, status].join(', ')} style={styles.row}>{summary}</View>}
    {hasMore && <Fold open={open} style={styles.details}>
      {details.map(([label, value]) => <View key={label}><Text style={styles.detailLabel}>{label}</Text><Text style={styles.detailValue}>{value}</Text></View>)}
      {session.imageUrl && (lost
        ? <View style={styles.lost}><Text style={styles.detailLabel}>{t('เปิดภาพเช็กชื่อไม่ได้')}</Text><Pressable onPress={onRefresh} style={styles.textButton}><Text style={styles.link}>{t('โหลดใหม่')}</Text></Pressable></View>
        : <Image source={{ uri: session.imageUrl }} onError={() => setLost(true)} accessibilityLabel={t('ภาพเช็กชื่อของฉัน')} style={styles.photo} resizeMode="cover" />)}
    </Fold>}
  </View>;
}

function HistorySkeleton() {
  const t = useT();
  const styles = useStyles();
  return <>
    <FilterableSkeleton title={t('ประวัติเข้าเรียน')} />
    <Skeleton label={t('กำลังโหลดรายละเอียด')} style={styles.month}>
      <TextBone like={styles.monthTitle} width={104} />
      <View style={styles.list}>{times(4, index => <View key={index} style={[styles.row, index > 0 && styles.divided, rowFade(index)]}>
        <View style={styles.date}><TextBone like={styles.dateNumber} width={24} /><TextBone like={styles.dateName} width={18} /></View><View style={styles.rowText}><TextBone like={styles.time} width={96} /></View>
        <Bone style={styles.statusBone} /><View style={styles.noChevron} />
      </View>)}</View>
    </Skeleton>
  </>;
}

const useStyles = themed(({ typography, cardSurface, colors }) => StyleSheet.create({
  root: { gap: 12 },
  top: { marginTop: 8 },
  heading: { ...typography.sectionTitle },
  empty: { ...cardSurface, padding: 20, fontSize: 14, lineHeight: 22, color: colors.muted, textAlign: 'center' },
  month: { gap: 6 },
  monthTitle: { fontSize: 14, lineHeight: 22, color: colors.muted },
  list: { ...cardSurface },
  divided: { borderTopWidth: 1, borderColor: colors.border },
  next: { flexDirection: 'row', columnGap: 16, paddingHorizontal: 18, paddingVertical: 12 },
  nextLabel: { fontSize: 14, lineHeight: 26, color: colors.muted },
  nextText: { flex: 1, minWidth: 0, alignItems: 'flex-end' },
  // ห้องกับชื่อสอบยาวขึ้นบรรทัดใหม่ ยังชิดขวาเหมือนเวลา
  nextLine: { textAlign: 'right' },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 12, paddingRight: 14, paddingVertical: 10 },
  rowText: { flex: 1, minWidth: 0 },
  // ทุกแถวกว้างเท่ากัน เวลาจึงเรียงตรงกัน
  date: { width: 44, alignItems: 'center' },
  dateNumber: { fontSize: 18, lineHeight: 24, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  dateName: { fontSize: 12, lineHeight: 16, color: colors.muted },
  time: { fontSize: 16, lineHeight: 26, fontWeight: '500', color: colors.ink, fontVariant: ['tabular-nums'] },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  statusBone: { width: 66, height: 27, borderRadius: 14 },
  noChevron: { width: 18 },
  details: { gap: 8, marginLeft: 66, marginRight: 16, paddingBottom: 14 },
  lost: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  detailLabel: { fontSize: 13, lineHeight: 20, color: colors.muted },
  detailValue: { fontSize: 15, lineHeight: 24, fontWeight: '500', color: colors.ink },
  photo: { width: 112, height: 112, borderRadius: 12, marginTop: 4, backgroundColor: colors.background },
  more: { alignSelf: 'center', minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  textButton: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 },
  link: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.action },
  error: { ...cardSurface, padding: 16, gap: 4, alignItems: 'flex-start' },
  errorText: { fontSize: 14, lineHeight: 22, color: colors.danger },
}));
