import { useMemo, useState } from 'react';
import { Animated, ScrollView as Row, StyleSheet, View } from 'react-native';
import { clock } from '../lib/agenda';
import { formatBuddhistDate } from '../lib/attendance';
import { DOCUMENT_FIELDS, filterLeaves, LEAVE_STATUS_LABEL, NO_LEAVE_FILTER, OCR_STATUS_LABEL, sentOn, type LeaveFilter } from '../lib/leave';
import { useT } from '../lib/preferences';
import type { LeaveRequest } from '../lib/types';
import { AppIcon } from '../ui/AppIcon';
import { MonthCalendar } from '../ui/MonthCalendar';
import { Reveal, useSlide } from '../ui/motion';
import { Pressable, Text } from '../ui/primitives';
import { Bone, rowFade, Skeleton, TextBone, times, titleWidth } from '../ui/Skeleton';
import { SelectField } from '../ui/SelectField';
import { themed, useTheme } from '../ui/theme';

const STATUSES = ['all', 'pending', 'approved', 'rejected'] as const;

export function LeaveRequests({ requests }: { requests: LeaveRequest[] }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [filter, setFilter] = useState<LeaveFilter>(NO_LEAVE_FILTER);
  const [choosing, setChoosing] = useState(false);
  const change = (next: Partial<LeaveFilter>) => setFilter(current => ({ ...current, ...next }));

  const courses = useMemo(() => [...new Map(requests.map(({ session }) => [session.courseId, session])).values()], [requests]);
  const shown = filterLeaves(requests, filter);
  const inStatus = filterLeaves(requests, { ...filter, status: 'all' });
  // วันที่กดได้คือวันที่มีใบลาตามสถานะและวิชาที่เลือกอยู่
  const marks = new Map<string, number>();
  for (const { session } of filterLeaves(requests, { ...filter, onDate: null })) marks.set(session.onDate, (marks.get(session.onDate) ?? 0) + 1);
  const course = courses.find(({ courseId }) => courseId === filter.courseId);
  const picked = [
    course && { key: 'course', label: course.courseCode, clear: () => change({ courseId: null }) },
    filter.onDate && { key: 'day', label: t(formatBuddhistDate(filter.onDate)), clear: () => change({ onDate: null }) },
  ].filter(item => !!item);
  const filtered = picked.length > 0 || filter.status !== 'all';

  return <View style={styles.root}>
    <View style={styles.top}>
      <Text accessibilityRole="header" style={styles.heading}>{t('คำขอลาของฉัน')}</Text>
      {requests.length > 0 && <Pressable accessibilityState={{ expanded: choosing }} onPress={() => setChoosing(!choosing)} style={[styles.toggle, choosing && styles.toggleOn]}>
        <AppIcon name="filter" size={18} color={choosing ? colors.action : colors.ink} /><Text style={[styles.toggleText, choosing && styles.toggleTextOn]}>{t('ตัวกรอง')}</Text>
        {picked.length > 0 && <Text maxFontSizeMultiplier={1.2} style={styles.badge}>{picked.length}</Text>}
      </Pressable>}
    </View>
    {requests.length === 0 ? <Text style={styles.muted}>{t('ยังไม่มีคำขอลา')}</Text> : <>
      <Row horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" style={styles.chipsRow} contentContainerStyle={styles.chips}>
        {STATUSES.map(status => {
          const selected = filter.status === status;
          const count = status === 'all' ? inStatus.length : inStatus.filter(request => request.status === status).length;
          return <Pressable key={status} accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={() => change({ status })} style={[styles.chip, selected && styles.chipOn]}>
            <Text style={[styles.chipText, selected && styles.chipTextOn]}>{t(status === 'all' ? 'ทั้งหมด' : LEAVE_STATUS_LABEL[status])} {count}</Text>
          </Pressable>;
        })}
      </Row>
      {choosing && <Reveal rise={-8} style={styles.panel}>
        <SelectField label={t('รายวิชา')} placeholder={t('ทุกวิชา')} value={filter.courseId ?? ''}
          options={[{ value: '', label: t('ทุกวิชา') }, ...courses.map(item => ({ value: item.courseId, label: `${item.courseCode} · ${item.courseName}` }))]}
          onChange={value => change({ courseId: value || null })} />
        <View style={styles.dates}><Text style={styles.label}>{t('วันที่ของคาบ')}</Text><MonthCalendar countLabel={count => `${count} ใบ`} value={filter.onDate} marks={marks} onChange={onDate => change({ onDate })} /></View>
      </Reveal>}
      {picked.length > 0 && <View style={styles.picked}>
        {picked.map(item => <Pressable key={item.key} accessibilityLabel={t(`เลิกกรอง ${item.label}`)} onPress={item.clear} style={styles.pick}><Text style={styles.pickText}>{item.label}</Text><AppIcon name="close" size={16} color={colors.onSelected} /></Pressable>)}
      </View>}
      {shown.length === 0 && <View style={styles.none}><Text style={styles.muted}>{t('ไม่มีใบลาตามที่เลือก')}</Text></View>}
      {shown.map((request, index) => <Reveal key={request.id} order={index}><LeaveCard request={request} /></Reveal>)}
      {filtered && <Pressable onPress={() => setFilter(NO_LEAVE_FILTER)} style={styles.clear}><Text style={styles.clearText}>{t('ล้างตัวกรอง')}</Text></Pressable>}
    </>}
  </View>;
}

export function LeaveRequestsSkeleton() {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  return <View style={styles.root}>
    <View style={styles.top}><Text accessibilityRole="header" style={styles.heading}>{t('คำขอลาของฉัน')}</Text><View style={[styles.toggle, styles.toggleWaiting]}><AppIcon name="filter" size={18} color={colors.muted} /><Text style={[styles.toggleText, styles.muted]}>{t('ตัวกรอง')}</Text></View></View>
    <Skeleton label={t('กำลังโหลดคำขอลา')} style={styles.root}>
      <View style={styles.chipBones}>{[46, 52, 70, 64].map((width, index) => <View key={index} style={styles.chip}><TextBone like={styles.chipText} width={width} /></View>)}</View>
      {times(4, index => <View key={index} style={[styles.card, styles.summary, rowFade(index)]}>
        <View style={styles.summaryText}><TextBone like={styles.name} width={titleWidth(index)} /><TextBone like={styles.muted} width="30%" /><TextBone like={styles.muted} width="76%" /></View>
        <Bone style={styles.statusBone} />
      </View>)}
    </Skeleton>
  </View>;
}

// เห็นแค่วิชา วันเวลา และสถานะ กดแล้วค่อยเปิดรายละเอียด
function LeaveCard({ request }: { request: LeaveRequest }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const turn = useSlide(open ? 1 : 0);
  const { session } = request;
  const when = `${t(formatBuddhistDate(session.onDate))} · ${clock(Date.parse(session.startsAt))}–${clock(Date.parse(session.endsAt))}`;
  const status = t(LEAVE_STATUS_LABEL[request.status]);
  const details = [
    [t('หมายเหตุจากอาจารย์'), request.reviewNote],
    [t('เหตุผลการลา'), request.reason],
    [t('กลุ่มเรียน'), session.section],
    [t('ห้องเรียน'), session.roomName],
    ...DOCUMENT_FIELDS.map(([key, label]) => [t(label), request.documentDetails?.[key] && (key === 'facility' ? request.documentDetails[key] : t(formatBuddhistDate(request.documentDetails[key])))]),
    [t('หลักฐานการลา'), t(OCR_STATUS_LABEL[request.ocrStatus])],
    [t('ส่งเมื่อ'), t(formatBuddhistDate(sentOn(request.createdAt)))],
  ].filter((line): line is [string, string] => !!line[1]);
  return <View style={styles.card}>
    <Pressable still accessibilityState={{ expanded: open }} accessibilityLabel={[session.courseName, session.courseCode, when, status].join(', ')} onPress={() => setOpen(!open)} style={styles.summary}>
      <View style={styles.summaryText}>
        <Text style={styles.name}>{session.courseName}</Text>
        <Text style={styles.muted}>{session.courseCode}{session.kind === 'exam' ? ` · ${t('สอบ')}` : ''}</Text>
        <Text style={styles.muted}>{when}</Text>
        {session.cancelled && <Text style={styles.cancelled}>{t('คาบนี้ถูกลบแล้ว')}</Text>}
      </View>
      <View style={styles.end}>
        <Text maxFontSizeMultiplier={1.4} style={[styles.status, styles[request.status]]}>{status}</Text>
        <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['90deg', '270deg'] }) }] }}><AppIcon name="chevron" size={18} color={colors.muted} /></Animated.View>
      </View>
    </Pressable>
    {open && <Reveal rise={-8} style={styles.details}>{details.map(([label, value]) => <View key={label}><Text style={styles.detailLabel}>{label}</Text><Text selectable style={styles.value}>{value}</Text></View>)}</Reveal>}
  </View>;
}

const useStyles = themed(({ colors, cardSurface }) => StyleSheet.create({
  root: { gap: 12 },
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 },
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  toggleOn: { borderColor: colors.action },
  toggleTextOn: { color: colors.action },
  toggleText: { fontSize: 14, lineHeight: 22, fontWeight: '500' },
  badge: { minWidth: 20, height: 20, borderRadius: 10, overflow: 'hidden', paddingHorizontal: 5, fontSize: 12, lineHeight: 20, fontWeight: '600', textAlign: 'center', color: colors.onAction, backgroundColor: colors.fill },
  panel: { ...cardSurface, padding: 16, gap: 16 },
  dates: { gap: 4 },
  label: { fontSize: 14, lineHeight: 22, fontWeight: '500' },
  chipsRow: { flexGrow: 0, marginHorizontal: -18 },
  chips: { gap: 8, paddingHorizontal: 18 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.fill, borderColor: colors.fill },
  chipText: { fontSize: 14, lineHeight: 22, color: colors.muted },
  chipTextOn: { color: colors.onAction, fontWeight: '500' },
  picked: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pick: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 12, borderRadius: 12, backgroundColor: colors.selected },
  pickText: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.onSelected },
  none: { ...cardSurface, padding: 20, alignItems: 'center' },
  clear: { alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  clearText: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.action },
  card: { ...cardSurface },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  summaryText: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 26, fontWeight: '500' },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  cancelled: { fontSize: 13, lineHeight: 21, color: colors.danger },
  end: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  status: { fontSize: 13, lineHeight: 21, fontWeight: '500', borderRadius: 999, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 3 },
  approved: { color: colors.success, backgroundColor: colors.successBg },
  pending: { color: colors.warning, backgroundColor: colors.warningBg },
  rejected: { color: colors.danger, backgroundColor: colors.dangerBg },
  toggleWaiting: { minHeight: 48 },
  chipBones: { flexDirection: 'row', gap: 8 },
  statusBone: { width: 72, height: 27, borderRadius: 14 },
  details: { gap: 12, marginHorizontal: 16, paddingVertical: 14, borderTopWidth: 1, borderColor: colors.border },
  detailLabel: { fontSize: 13, lineHeight: 21, color: colors.muted },
  value: { fontSize: 15, lineHeight: 24 },
}));
