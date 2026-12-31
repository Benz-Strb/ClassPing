import { useMemo, useState } from 'react';
import { Animated, StyleSheet, useWindowDimensions, View } from 'react-native';
import { clock } from '../lib/agenda';
import { formatBuddhistDate, formatDays } from '../lib/attendance';
import { filterLeaves, LEAVE_STATUS_LABEL, NO_LEAVE_FILTER, OCR_STATUS_LABEL, sentOn, type LeaveFilter } from '../lib/leave';
import { useT } from '../lib/preferences';
import { courseLabel } from '../lib/timetable-grid';
import type { LeaveRequest } from '../lib/types';
import { AppIcon } from '../ui/AppIcon';
import { Filterable, FilterableSkeleton, type FilterGroup } from '../ui/FilterSheet';
import { MonthCalendar } from '../ui/MonthCalendar';
import { Fold } from '../ui/Fold';
import { useDragSelect } from '../ui/drag-select';
import { Reveal, useSlide } from '../ui/motion';
import { Pressable, Text } from '../ui/primitives';
import { Bone, rowFade, Skeleton, TextBone, times, titleWidth } from '../ui/Skeleton';
import { themed, useTheme } from '../ui/theme';

const STATUSES = ['all', 'pending', 'approved', 'rejected'] as const;
const TABS_PAD = 4;

export function LeaveRequests({ requests }: { requests: LeaveRequest[] }) {
  const t = useT();
  const styles = useStyles();
  const [filter, setFilter] = useState<LeaveFilter>(NO_LEAVE_FILTER);
  const { fontScale } = useWindowDimensions();
  const change = (next: Partial<LeaveFilter>) => setFilter(current => ({ ...current, ...next }));

  // ตัวหนังสือใหญ่จะขึ้นสองแถว ลากไม่ได้ กดได้อย่างเดียว
  const large = fontScale > 1.4;
  const { track, pill, shown: at, press } = useDragSelect({ count: STATUSES.length, index: STATUSES.indexOf(filter.status), pad: TABS_PAD, enabled: !large, onPick: index => change({ status: STATUSES[index] }) });

  const courses = useMemo(() => [...new Map(requests.map(({ session }) => [session.courseId, session])).values()], [requests]);
  const shown = filterLeaves(requests, filter);
  const inStatus = filterLeaves(requests, { ...filter, status: 'all' });
  const groups = (draft: LeaveFilter, pick: (next: Partial<LeaveFilter>) => void): FilterGroup<LeaveFilter>[] => {
    // วันที่มีวงกลมคือวันที่มีใบลาตามสถานะและวิชาที่เลือกอยู่
    const marks = new Map<string, number>();
    for (const { session } of filterLeaves(requests, { ...draft, days: null })) marks.set(session.onDate, (marks.get(session.onDate) ?? 0) + 1);
    return [
      {
        key: 'courseId', label: t('รายวิชา'), empty: t('ทุกวิชา'),
        // ชื่อซ้ำกันได้ เช่นคนละกลุ่ม ต้องบอกรหัสด้วย
        options: courses.map(item => ({ value: item.courseId, label: courses.some(other => other !== item && other.courseName === item.courseName) ? `${item.courseName}, ${t(courseLabel(item.courseCode, item.section))}` : item.courseName })),
      },
      {
        key: 'days', label: t('วันที่ของคาบ'), text: draft.days ? t(formatDays(draft.days)) : '',
        calendar: marks.size > 0 || draft.days
          ? <MonthCalendar countLabel={count => `${count} ใบ`} value={draft.days} marks={marks} onChange={days => pick({ days })} />
          : <Text style={styles.muted}>{t('ไม่มีใบลาตามที่เลือก')}</Text>,
      },
    ];
  };

  return <View style={styles.root}>
    {requests.length === 0 ? <><Text accessibilityRole="header" style={styles.heading}>{t('คำขอลาของฉัน')}</Text><Text style={styles.muted}>{t('ยังไม่มีคำขอลา')}</Text></> : <>
      <Filterable title={t('คำขอลาของฉัน')} value={filter} cleared={NO_LEAVE_FILTER} groups={groups} onApply={setFilter}
        count={draft => filterLeaves(requests, draft).length} show={count => t(`ดู ${count} ใบ`)} none={t('ไม่มีใบลาตามที่เลือก')} />
      <View accessibilityRole="radiogroup" style={styles.tabs} {...track}>
        {pill && !large && <Animated.View pointerEvents="none" style={[styles.pill, pill]} />}
        {STATUSES.map((status, index) => {
          const selected = index === at;
          const count = status === 'all' ? inStatus.length : inStatus.filter(request => request.status === status).length;
          const label = t(status === 'all' ? 'ทั้งหมด' : LEAVE_STATUS_LABEL[status]);
          return <Pressable key={status} accessibilityRole="radio" accessibilityLabel={`${label} ${count}`} accessibilityState={{ checked: filter.status === status }} onPress={() => press(index)} style={[styles.tab, large && styles.wideTab, large && selected && styles.tabOn]}>
            <Text style={[styles.tabCount, selected && styles.tabTextOn]}>{count}</Text><Text style={[styles.tabText, selected && styles.tabTextOn]}>{label}</Text>
          </Pressable>;
        })}
      </View>
      {shown.length === 0 && <View style={styles.none}><Text style={styles.muted}>{t('ไม่มีใบลาตามที่เลือก')}</Text></View>}
      {shown.map((request, index) => <Reveal key={request.id} order={index}><LeaveCard request={request} /></Reveal>)}
    </>}
  </View>;
}

export function LeaveRequestsSkeleton() {
  const t = useT();
  const styles = useStyles();
  return <View style={styles.root}>
    <FilterableSkeleton title={t('คำขอลาของฉัน')} />
    <Skeleton label={t('กำลังโหลดคำขอลา')} style={styles.root}>
      <View style={styles.tabs}>{STATUSES.map(status => <View key={status} style={styles.tab}><TextBone like={styles.tabCount} width={16} /><Text style={styles.tabText}>{t(status === 'all' ? 'ทั้งหมด' : LEAVE_STATUS_LABEL[status])}</Text></View>)}</View>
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
  const { fontScale } = useWindowDimensions();
  const { session } = request;
  const when = `${t(formatBuddhistDate(session.onDate))}, ${clock(Date.parse(session.startsAt))}–${clock(Date.parse(session.endsAt))}`;
  const status = t(LEAVE_STATUS_LABEL[request.status]);
  const paper = request.documentDetails;
  const day = (date?: string) => date && t(formatBuddhistDate(date));
  // แต่ละแถวอ่านคู่กัน ช่องไหนไม่มีข้อมูลก็ไม่ขึ้น
  const rows = [
    [[t('สถานพยาบาล'), paper?.facility], [t('วันที่ออกเอกสาร'), day(paper?.documentDate)]],
    [[t('วันเริ่มลา'), day(paper?.leaveStartDate)], [t('วันสิ้นสุดลา'), day(paper?.leaveEndDate)]],
    [[t('ห้องเรียน'), session.roomName], [t('ส่งเมื่อ'), day(sentOn(request.createdAt))]],
  ].map(row => row.filter((pair): pair is [string, string] => !!pair[1])).filter(row => row.length > 0);
  // ตรวจเสร็จแล้วไม่ต้องบอกว่าอ่านเอกสารถึงไหน
  const reading = request.status === 'pending' && request.ocrStatus !== 'completed';
  return <View style={styles.card}>
    <Pressable still accessibilityState={{ expanded: open }} accessibilityLabel={[session.courseName, session.courseCode, when, status].join(', ')} onPress={() => setOpen(!open)} style={styles.summary}>
      <View style={styles.summaryText}>
        <Text style={styles.name}>{session.courseName}</Text>
        <Text style={styles.muted}>{[t(courseLabel(session.courseCode, session.section)), session.kind === 'exam' && t('สอบ')].filter(Boolean).join(', ')}</Text>
        <Text style={styles.muted}>{when}</Text>
        {session.cancelled && <Text style={styles.cancelled}>{t('คาบนี้ถูกลบแล้ว')}</Text>}
      </View>
      <View style={styles.end}>
        <Text maxFontSizeMultiplier={1.4} style={[styles.status, styles[request.status]]}>{status}</Text>
        <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['90deg', '270deg'] }) }] }}><AppIcon name="chevron" size={18} color={colors.muted} /></Animated.View>
      </View>
    </Pressable>
    <Fold open={open} style={styles.details}>
      {request.reviewNote && <View style={[styles.reply, request.status === 'rejected' && styles.replyRejected]}><Detail label={t('หมายเหตุจากอาจารย์')} value={request.reviewNote} /></View>}
      <Detail label={t('เหตุผลการลา')} value={request.reason} />
      {rows.map(row => <View key={row[0][0]} style={[styles.pair, fontScale > 1.4 && styles.stacked]}>{row.map(([label, value]) => <View key={label} style={fontScale <= 1.4 && styles.half}><Detail label={label} value={value} /></View>)}</View>)}
      {reading && <Detail label={t('หลักฐานการลา')} value={t(OCR_STATUS_LABEL[request.ocrStatus])} />}
    </Fold>
  </View>;
}

function Detail({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return <View><Text style={styles.detailLabel}>{label}</Text><Text selectable style={styles.value}>{value}</Text></View>;
}

const useStyles = themed(({ colors, cardSurface }) => StyleSheet.create({
  root: { gap: 12 },
  heading: { marginTop: 8, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  tabs: { ...cardSurface, flexDirection: 'row', flexWrap: 'wrap', borderWidth: 0, padding: TABS_PAD },
  pill: { position: 'absolute', top: TABS_PAD, bottom: TABS_PAD, left: TABS_PAD, borderRadius: 14, backgroundColor: colors.selected },
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', paddingVertical: 4, borderRadius: 14 },
  // มีสีพื้นไว้ก่อน Android เติมสีทีหลังแล้วมุมโค้งหาย
  wideTab: { backgroundColor: colors.surface, flexBasis: '50%' },
  tabOn: { backgroundColor: colors.selected },
  tabCount: { fontSize: 17, lineHeight: 26, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  tabText: { fontSize: 13, lineHeight: 21, color: colors.muted, textAlign: 'center' },
  tabTextOn: { color: colors.onSelected, fontWeight: '500' },
  none: { ...cardSurface, padding: 20, alignItems: 'center' },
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
  statusBone: { width: 72, height: 27, borderRadius: 14 },
  details: { gap: 12, marginHorizontal: 16, paddingVertical: 14, borderTopWidth: 1, borderColor: colors.border },
  pair: { flexDirection: 'row', gap: 12 },
  stacked: { flexDirection: 'column' },
  half: { width: '50%', flexShrink: 1 },
  reply: { padding: 12, borderRadius: 12, backgroundColor: colors.background },
  replyRejected: { backgroundColor: colors.dangerBg },
  detailLabel: { fontSize: 13, lineHeight: 21, color: colors.muted },
  value: { fontSize: 15, lineHeight: 24 },
}));
