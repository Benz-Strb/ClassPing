import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Image, StyleSheet, View } from 'react-native';
import { clock, monthTitle, shortDate } from '../lib/agenda';
import { apiGet } from '../lib/api';
import { byMonth, filterHistory, formatBuddhistDate, formatOutOfRoom, formatRate, HISTORY_STATUS, NO_HISTORY_FILTER, type AttendedSession, type HistoryFilter } from '../lib/attendance';
import { expireResponses, recall } from '../lib/memory';
import { useT } from '../lib/preferences';
import type { AttendanceCounts } from '../lib/types';
import { AppIcon } from '../ui/AppIcon';
import { MonthCalendar } from '../ui/MonthCalendar';
import { Arrived, Reveal, useSlide, useWaited } from '../ui/motion';
import { Pressable, Text } from '../ui/primitives';
import { SelectField } from '../ui/SelectField';
import { Bone, rowFade, Skeleton, TextBone, times } from '../ui/Skeleton';
import { AttendanceMeter } from '../ui/StudyFeedback';
import { themed, useTheme } from '../ui/theme';

interface CourseAttendance {
  student: {
    counts: AttendanceCounts;
    attendanceRate: number;
    outOfRoomSeconds?: number;
    sessions: AttendedSession[];
  };
}

const COUNTS = ['present', 'late', 'absent', 'leave'] as const;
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
  const notes = student ? [
    `มีผลแล้ว ${student.counts.total - student.counts.pending} คาบ`,
    student.counts.pending > 0 && `รอตรวจ ${student.counts.pending} คาบ`,
    formatOutOfRoom(student.outOfRoomSeconds ?? 0),
  ].filter(note => !!note).map(note => t(note as string)).join(' · ') : '';

  return <View style={styles.root}>
    {error && <View style={styles.error}><Text accessibilityRole="alert" style={styles.errorText}>{t(error)}</Text><Pressable style={styles.textButton} onPress={refresh}><Text style={styles.link}>{t('ลองใหม่')}</Text></Pressable></View>}
    {!student && !error && <Skeleton label={t('กำลังโหลดผลเข้าเรียน')} style={styles.summary}>
      <View style={styles.rateRow}><Text style={styles.rateLabel}>{t('อัตราเข้าเรียน')}</Text><TextBone like={styles.rate} width={104} /></View>
      <Bone style={styles.meterBone} />
      <View style={styles.counts}>{COUNTS.map(key => <View key={key} style={styles.count}><TextBone like={styles.number} width={22} /><Text style={styles.countLabel}>{t(HISTORY_STATUS[key])}</Text></View>)}</View>
      <View style={styles.note}><TextBone like={styles.noteText} width={150} /></View>
    </Skeleton>}
    {student && <Arrived waited={waited}><Reveal style={styles.summary}>
      <View style={styles.rateRow}><Text style={styles.rateLabel}>{t('อัตราเข้าเรียน')}</Text><Text style={styles.rate}>{formatRate(student.counts, student.attendanceRate)}</Text></View>
      <AttendanceMeter rate={student.attendanceRate} confirmed={student.counts.total - student.counts.pending} />
      <View style={styles.counts}>{COUNTS.map(key => <View key={key} accessible accessibilityLabel={`${t(HISTORY_STATUS[key])} ${t(`${student.counts[key]} คาบ`)}`} style={styles.count}>
        <Text style={[styles.number, student.counts[key] > 0 ? styles[`${key}Number`] : styles.zero]}>{student.counts[key]}</Text><Text style={styles.countLabel}>{t(HISTORY_STATUS[key])}</Text>
      </View>)}</View>
      <View style={styles.note}><Text style={styles.noteText}>{notes}</Text></View>
    </Reveal></Arrived>}
    {children}
    {student ? <Arrived waited={waited}><History sessions={student.sessions} onRefresh={refresh} /></Arrived> : !error && <HistorySkeleton />}
  </View>;
}

function History({ sessions, onRefresh }: { sessions: AttendedSession[]; onRefresh: () => void }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [filter, setFilter] = useState<HistoryFilter>(NO_HISTORY_FILTER);
  const [choosing, setChoosing] = useState(false);
  const [all, setAll] = useState(false);
  const change = (next: Partial<HistoryFilter>) => setFilter(current => ({ ...current, ...next }));

  const found = useMemo(() => filterHistory(sessions, filter), [filter, sessions]);
  // วันที่กดได้คือวันที่มีคาบตามสถานะและประเภทที่เลือกอยู่
  const marks = useMemo(() => {
    const days = new Map<string, number>();
    for (const { onDate } of filterHistory(sessions, { ...filter, onDate: null })) days.set(onDate, (days.get(onDate) ?? 0) + 1);
    return days;
  }, [filter, sessions]);
  const picked = [
    filter.status && { key: 'status', label: t(HISTORY_STATUS[filter.status]), clear: () => change({ status: null }) },
    filter.kind && { key: 'kind', label: t(filter.kind === 'exam' ? 'คาบสอบ' : 'คาบเรียน'), clear: () => change({ kind: null }) },
    filter.onDate && { key: 'day', label: t(formatBuddhistDate(filter.onDate)), clear: () => change({ onDate: null }) },
  ].filter(item => !!item);
  const short = !all && picked.length === 0 && found.length > RECENT;

  return <>
    <View style={styles.top}>
      <Text accessibilityRole="header" style={styles.heading}>{t('ประวัติเข้าเรียน')}</Text>
      {sessions.length > 0 && <Pressable accessibilityState={{ expanded: choosing }} onPress={() => setChoosing(!choosing)} style={[styles.toggle, choosing && styles.toggleOn]}>
        <AppIcon name="filter" size={18} color={choosing ? colors.action : colors.ink} /><Text style={[styles.toggleText, choosing && styles.toggleTextOn]}>{t('ตัวกรอง')}</Text>
      </Pressable>}
    </View>
    {choosing && <Reveal rise={-8} style={styles.panel}>
      <SelectField label={t('ผลเข้าเรียน')} placeholder={t('ทุกผล')} value={filter.status ?? ''}
        options={[{ value: '', label: t('ทุกผล') }, ...Object.entries(HISTORY_STATUS).filter(([key]) => sessions.some(({ status }) => status === key)).map(([value, label]) => ({ value, label: t(label) }))]}
        onChange={value => change({ status: (value || null) as HistoryFilter['status'] })} />
      <SelectField label={t('ประเภทคาบ')} placeholder={t('ทั้งหมด')} value={filter.kind ?? ''}
        options={[{ value: '', label: t('ทั้งหมด') }, { value: 'class', label: t('คาบเรียน') }, { value: 'exam', label: t('คาบสอบ') }]}
        onChange={value => change({ kind: (value || null) as HistoryFilter['kind'] })} />
      {(marks.size > 0 || filter.onDate) && <View style={styles.dates}><Text style={styles.label}>{t('วันที่ของคาบ')}</Text><MonthCalendar countLabel={count => `${count} คาบ`} value={filter.onDate} marks={marks} onChange={onDate => change({ onDate })} /></View>}
    </Reveal>}
    {picked.length > 0 && <View style={styles.picked}>
      {picked.map(item => <Pressable key={item.key} accessibilityLabel={t(`เลิกกรอง ${item.label}`)} onPress={item.clear} style={styles.pick}><Text style={styles.pickText}>{item.label}</Text><AppIcon name="close" size={16} color={colors.onSelected} /></Pressable>)}
    </View>}
    {found.length === 0 && <Text style={styles.empty}>{t(sessions.length ? 'ไม่มีคาบตามที่เลือก' : 'ยังไม่มีคาบที่เริ่มเรียนแล้ว')}</Text>}
    {byMonth(short ? found.slice(0, RECENT) : found).map(({ month, sessions: inMonth }, index) => <Reveal key={month} order={index} style={styles.month}>
      <Text style={styles.monthTitle}>{t(monthTitle(month))}</Text>
      <View style={styles.list}>{inMonth.map((session, at) => <HistoryRow key={session.sessionId} first={at === 0} session={session} onRefresh={onRefresh} />)}</View>
    </Reveal>)}
    {short && <Pressable onPress={() => setAll(true)} style={styles.more}><Text style={styles.link}>{t(`ดูทั้งหมด ${found.length} คาบ`)}</Text></Pressable>}
    {picked.length > 0 && <Pressable onPress={() => setFilter(NO_HISTORY_FILTER)} style={styles.more}><Text style={styles.link}>{t('ล้างตัวกรอง')}</Text></Pressable>}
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
    <View style={styles.top}><Text accessibilityRole="header" style={styles.heading}>{t('ประวัติเข้าเรียน')}</Text><View style={[styles.toggle, styles.toggleWaiting]}><AppIcon name="filter" size={18} color={colors.muted} /><Text style={[styles.toggleText, styles.muted]}>{t('ตัวกรอง')}</Text></View></View>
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
  summary: { ...cardSurface, padding: 18, gap: 12 },
  rateRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  rateLabel: { fontSize: 16, lineHeight: 26, fontWeight: '500', color: colors.ink },
  rate: { fontSize: 32, lineHeight: 44, fontWeight: '600', color: colors.action, fontVariant: ['tabular-nums'] },
  meterBone: { height: 8, borderRadius: 4 },
  counts: { flexDirection: 'row', marginTop: 4 },
  count: { flex: 1, alignItems: 'center' },
  number: { fontSize: 20, lineHeight: 30, fontWeight: '600', fontVariant: ['tabular-nums'] },
  presentNumber: { color: colors.success },
  lateNumber: { color: colors.warning },
  absentNumber: { color: colors.danger },
  leaveNumber: { color: colors.action },
  zero: { color: colors.muted, fontWeight: '400' },
  countLabel: { fontSize: 13, lineHeight: 21, color: colors.muted },
  note: { borderTopWidth: 1, borderColor: colors.border, paddingTop: 10 },
  noteText: { fontSize: 13, lineHeight: 21, color: colors.muted },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 },
  heading: { ...typography.sectionTitle },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  toggleOn: { borderColor: colors.action },
  toggleText: { fontSize: 14, lineHeight: 22, fontWeight: '500' },
  toggleTextOn: { color: colors.action },
  toggleWaiting: { minHeight: 48 },
  panel: { ...cardSurface, padding: 16, gap: 16 },
  dates: { gap: 4 },
  label: { fontSize: 14, lineHeight: 22, fontWeight: '500' },
  picked: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pick: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 12, borderRadius: 12, backgroundColor: colors.selected },
  pickText: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.onSelected },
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
  present: { color: colors.success, backgroundColor: colors.successBg },
  late: { color: colors.warning, backgroundColor: colors.warningBg },
  absent: { color: colors.danger, backgroundColor: colors.dangerBg },
  leave: { color: colors.onSelected, backgroundColor: colors.infoBg },
  pending: { color: colors.muted, backgroundColor: colors.background },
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
