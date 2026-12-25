import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Image, StyleSheet, View } from 'react-native';
import { clock, monthTitle, shortDate } from '../lib/agenda';
import { apiGet } from '../lib/api';
import { byMonth, filterHistory, formatBuddhistDate, formatOutOfRoom, HISTORY_STATUS, NO_HISTORY_FILTER, startedSessions, type AttendedSession, type HistoryFilter } from '../lib/attendance';
import { expireResponses, recall } from '../lib/memory';
import { useT } from '../lib/preferences';
import type { AttendanceCounts } from '../lib/types';
import { AppIcon } from '../ui/AppIcon';
import { Filterable, FilterableSkeleton, type FilterGroup } from '../ui/FilterSheet';
import { MonthCalendar } from '../ui/MonthCalendar';
import { Arrived, Reveal, useSlide, useWaited } from '../ui/motion';
import { Pressable, Text } from '../ui/primitives';
import { Bone, rowFade, Skeleton, TextBone, times } from '../ui/Skeleton';
import { AttendanceOverview, AttendanceOverviewSkeleton } from '../ui/StudyFeedback';
import { themed, useTheme } from '../ui/theme';

interface CourseAttendance {
  student: {
    counts: AttendanceCounts;
    attendanceRate: number;
    outOfRoomSeconds?: number;
    sessions: AttendedSession[];
  };
}

// คาบล่าสุดที่เห็นก่อนกดดูทั้งหมด
const RECENT = 6;

// children คือส่วนที่คั่นระหว่างสรุปกับประวัติ
export function AttendanceCourseSection({ courseId, refreshTick = 0, children }: { courseId: string; refreshTick?: number; children?: ReactNode }) {
  const t = useT();
  const styles = useStyles();
  const [reload, setReload] = useState(0);
  const path = `/me/reports/attendance/${encodeURIComponent(courseId)}?kind=all`;
  const [data, setData] = useState<CourseAttendance | null>(() => recall<CourseAttendance>(path) ?? null);
  const [error, setError] = useState<string | null>(null);
  const waited = useWaited(!data);
  const shown = useRef(path);

  useEffect(() => {
    let active = true;
    // โหลดซ้ำวิชาเดิมไม่ต้องล้างจอ
    setData(current => recall<CourseAttendance>(path) ?? (shown.current === path ? current : null));
    shown.current = path;
    setError(null);
    apiGet<CourseAttendance>(path)
      .then(result => { if (active) setData(result); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'โหลดรายละเอียดไม่สำเร็จ'); });
    return () => { active = false; };
  }, [path, reload, refreshTick]);

  const refresh = () => { expireResponses(); setReload(value => value + 1); };
  const student = data?.student;

  return <View style={styles.root}>
    {error && <View style={styles.error}><Text accessibilityRole="alert" style={styles.errorText}>{t(error)}</Text><Pressable style={styles.textButton} onPress={refresh}><Text style={styles.link}>{t('ลองใหม่')}</Text></Pressable></View>}
    {!student && !error && <AttendanceOverviewSkeleton label="อัตราเข้าเรียน" />}
    {student && <Arrived waited={waited}><Reveal><AttendanceOverview label="อัตราเข้าเรียน" counts={student.counts} rate={student.attendanceRate} outOfRoomSeconds={student.outOfRoomSeconds} /></Reveal></Arrived>}
    {children}
    {student ? <Arrived waited={waited}><History sessions={student.sessions} onRefresh={refresh} /></Arrived> : !error && <HistorySkeleton />}
  </View>;
}

function History({ sessions: term, onRefresh }: { sessions: AttendedSession[]; onRefresh: () => void }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [filter, setFilter] = useState<HistoryFilter>(NO_HISTORY_FILTER);
  const [all, setAll] = useState(false);
  const sessions = useMemo(() => startedSessions(term, Date.now()), [term]);

  const found = useMemo(() => filterHistory(sessions, filter), [filter, sessions]);
  const kinds = new Set(sessions.map(({ kind }) => kind));
  const groups = (draft: HistoryFilter, pick: (next: Partial<HistoryFilter>) => void): FilterGroup<HistoryFilter>[] => {
    // วันที่กดได้คือวันที่มีคาบตามผลและประเภทที่เลือกอยู่
    const marks = new Map<string, number>();
    for (const { onDate } of filterHistory(sessions, { ...draft, onDate: null })) marks.set(onDate, (marks.get(onDate) ?? 0) + 1);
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
        key: 'onDate', label: t('วันที่ของคาบ'), text: draft.onDate ? t(formatBuddhistDate(draft.onDate)) : '',
        calendar: marks.size > 0 || draft.onDate
          ? <MonthCalendar countLabel={count => `${count} คาบ`} value={draft.onDate} marks={marks} onChange={onDate => pick({ onDate })} />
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
      <View style={styles.list}>{inMonth.map((session, at) => <HistoryRow key={session.sessionId} first={at === 0} session={session} onRefresh={onRefresh} />)}</View>
    </Reveal>)}
    {short && <Pressable onPress={() => setAll(true)} style={styles.more}><Text style={styles.link}>{t(`ดูทั้งหมด ${found.length} คาบ`)}</Text></Pressable>}
  </>;
}

// เห็นแค่วัน เวลา และผล กดแล้วค่อยเปิดรายละเอียด
function HistoryRow({ session, first, onRefresh }: { session: AttendedSession; first: boolean; onRefresh: () => void }) {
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
  const when = [`${clock(Date.parse(session.startsAt))}–${clock(Date.parse(session.endsAt))}`, session.kind === 'exam' && t('สอบ'), out && t(out)].filter(Boolean).join(' · ');
  const details = [
    [t('หัวข้อ'), session.title],
    [t('ห้องเรียน'), session.roomName],
    [t('กล้องเห็นครั้งแรก'), session.firstSeenAt && clock(Date.parse(session.firstSeenAt))],
  ].filter((line): line is [string, string] => !!line[1]);
  const hasMore = details.length > 0 || !!session.imageUrl;
  const summary = <>
    <View style={styles.rowText}><Text style={styles.day}>{day}</Text><Text style={styles.muted}>{when}</Text></View>
    <Text maxFontSizeMultiplier={1.4} style={[styles.status, styles[session.status]]}>{status}</Text>
    {hasMore ? <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['90deg', '270deg'] }) }] }}><AppIcon name="chevron" size={18} color={colors.muted} /></Animated.View> : <View style={styles.noChevron} />}
  </>;
  return <View style={!first && styles.divided}>
    {hasMore
      ? <Pressable still accessibilityState={{ expanded: open }} accessibilityLabel={[day, when, status].join(', ')} onPress={() => setOpen(!open)} style={styles.row}>{summary}</Pressable>
      : <View accessible accessibilityLabel={[day, when, status].join(', ')} style={styles.row}>{summary}</View>}
    {open && hasMore && <Reveal rise={-8} style={styles.details}>
      {details.map(([label, value]) => <View key={label} style={styles.detail}><Text style={styles.detailLabel}>{label}</Text><Text style={styles.detailValue}>{value}</Text></View>)}
      {session.imageUrl && (lost
        ? <View style={styles.detail}><Text style={styles.detailLabel}>{t('เปิดภาพเช็กชื่อไม่ได้')}</Text><Pressable onPress={onRefresh} style={styles.textButton}><Text style={styles.link}>{t('โหลดใหม่')}</Text></Pressable></View>
        : <Image source={{ uri: session.imageUrl }} onError={() => setLost(true)} accessibilityLabel={t('ภาพเช็กชื่อของฉัน')} style={styles.photo} resizeMode="cover" />)}
    </Reveal>}
  </View>;
}

function HistorySkeleton() {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  return <>
    <FilterableSkeleton title={t('ประวัติเข้าเรียน')} />
    <Skeleton label={t('กำลังโหลดรายละเอียด')} style={styles.month}>
      <TextBone like={styles.monthTitle} width={104} />
      <View style={styles.list}>{times(4, index => <View key={index} style={[styles.row, index > 0 && styles.divided, rowFade(index)]}>
        <View style={styles.rowText}><TextBone like={styles.day} width={92} /><TextBone like={styles.muted} width={index % 2 ? 132 : 96} /></View>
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
  row: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 16, paddingRight: 14, paddingVertical: 10 },
  rowText: { flex: 1, minWidth: 0 },
  day: { fontSize: 16, lineHeight: 26, fontWeight: '500', color: colors.ink },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  status: { fontSize: 13, lineHeight: 21, fontWeight: '500', borderRadius: 999, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 3 },
  present: { color: colors.onSelected, backgroundColor: colors.selected },
  late: { color: colors.warning, backgroundColor: colors.warningBg },
  absent: { color: colors.danger, backgroundColor: colors.dangerBg },
  leave: { color: colors.muted, backgroundColor: colors.border },
  pending: { color: colors.ink, backgroundColor: colors.background },
  unrecorded: { color: colors.muted, backgroundColor: colors.background },
  statusBone: { width: 66, height: 27, borderRadius: 14 },
  noChevron: { width: 18 },
  details: { gap: 6, marginHorizontal: 16, paddingBottom: 14 },
  detail: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  detailLabel: { fontSize: 14, lineHeight: 22, color: colors.muted },
  detailValue: { flexShrink: 1, fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.ink },
  photo: { width: 112, height: 112, borderRadius: 12, marginTop: 4, backgroundColor: colors.background },
  more: { alignSelf: 'center', minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  textButton: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 },
  link: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.action },
  error: { ...cardSurface, padding: 16, gap: 4, alignItems: 'flex-start' },
  errorText: { fontSize: 14, lineHeight: 22, color: colors.danger },
}));
