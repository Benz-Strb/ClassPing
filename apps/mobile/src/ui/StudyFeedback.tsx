import { Animated, StyleSheet, useWindowDimensions, View } from 'react-native';
import { formatOutOfRoom, formatRate, HISTORY_STATUS, missedNote } from '../lib/attendance';
import { useT } from '../lib/preferences';
import type { AttendanceCounts, Missed } from '../lib/types';
import { useEnter } from './motion';
import { Text } from './primitives';
import { Bone, Skeleton, TextBone } from './Skeleton';
import { themed } from './theme';

export function AttendanceMeter({ rate, confirmed }: { rate: number; confirmed: number }) {
  const styles = useStyles();
  const grow = useEnter({ order: 3, duration: 800 });
  if (confirmed <= 0 || !Number.isFinite(rate)) return null;
  return <View accessible={false} style={styles.track}>
    <Animated.View style={[styles.fill, { width: `${Math.min(100, Math.max(0, rate))}%`, transform: [{ scaleX: grow }] }]} />
  </View>;
}

// จอแคบหรือตัวหนังสือใหญ่ ข้อความใต้สถิติขึ้นสองบรรทัด เผื่อที่ไว้เท่ากันทั้งตอนโหลดและโหลดเสร็จ
function useNoteSpace() {
  const { width, fontScale } = useWindowDimensions();
  return (width < 360 || fontScale > 1.1) && { minHeight: 11 + 42 * fontScale };
}

const COUNTS = ['present', 'late', 'absent', 'leave'] as const;

// สรุปผลเข้าเรียน ใช้ทั้งของทุกวิชารวมกันและของวิชาเดียว
export function AttendanceOverview({ label, counts, rate, outOfRoomSeconds = 0, missed }: { label: string; counts: AttendanceCounts; rate: number; outOfRoomSeconds?: number; missed?: Missed | null }) {
  const t = useT();
  const styles = useStyles();
  const noteSpace = useNoteSpace();
  const confirmed = counts.total - counts.pending;
  const notes = [
    `มีผลแล้ว ${confirmed} คาบ`,
    counts.pending > 0 && `รอตรวจ ${counts.pending} คาบ`,
    formatOutOfRoom(outOfRoomSeconds),
  ].filter(note => !!note).map(note => t(note as string)).join(' · ');
  return <View style={styles.summary}>
    <View style={styles.rateRow}><Text style={styles.rateLabel}>{t(label)}</Text><Text style={styles.rate}>{t(formatRate(counts, rate))}</Text></View>
    <AttendanceMeter rate={rate} confirmed={confirmed} />
    <View style={styles.counts}>{COUNTS.map(key => <View key={key} accessible accessibilityLabel={`${t(HISTORY_STATUS[key])} ${t(`${counts[key]} คาบ`)}`} style={styles.count}>
      <Text style={[styles.number, counts[key] > 0 ? styles[`${key}Number`] : styles.zero]}>{counts[key]}</Text><Text style={styles.countLabel}>{t(HISTORY_STATUS[key])}</Text>
    </View>)}</View>
    <View style={[styles.note, noteSpace]}><Text style={styles.noteText}>{notes}</Text></View>
    {missed && <MissedLine missed={missed} exams={counts.absent + counts.leave > missed.count} />}
  </View>;
}

// exams: ตัวเลขด้านบนมีคาบสอบที่ขาดหรือลาอยู่ด้วย บอกว่าทำไมไม่เท่ากัน
function MissedLine({ missed, exams }: { missed: Missed; exams: boolean }) {
  const t = useT();
  const styles = useStyles();
  const { text, tone } = missedNote(missed);
  return <View accessible style={styles.missed}>
    <Text style={styles.missedCount}>{t(`ขาดและลา ${missed.count}/${missed.max} ครั้ง`)}</Text>
    <Text style={[styles.missedNote, tone && styles[tone]]}>{t(text)}</Text>
    {exams && <Text style={[styles.noteText, styles.examsNote]}>{t('ไม่นับคาบสอบ')}</Text>}
  </View>;
}

export function AttendanceOverviewSkeleton({ label, limited = false }: { label: string; limited?: boolean }) {
  const t = useT();
  const styles = useStyles();
  const noteSpace = useNoteSpace();
  return <Skeleton label={t('กำลังโหลดผลเข้าเรียน')} style={styles.summary}>
    <View style={styles.rateRow}><Text style={styles.rateLabel}>{t(label)}</Text><TextBone like={styles.rate} width={90} /></View>
    <Bone style={styles.meterBone} />
    <View style={styles.counts}>{COUNTS.map(key => <View key={key} style={styles.count}><TextBone like={styles.number} width={22} /><Text style={styles.countLabel}>{t(HISTORY_STATUS[key])}</Text></View>)}</View>
    <View style={[styles.note, noteSpace]}><TextBone like={styles.noteText} width={150} /></View>
    {limited && <View style={styles.missed}><TextBone like={styles.missedCount} width={140} /><TextBone like={styles.missedNote} width={110} /></View>}
  </Skeleton>;
}

const useStyles = themed(({ colors, cardSurface }) => StyleSheet.create({
  track: { height: 8, borderRadius: 4, backgroundColor: colors.selected },
  fill: { transformOrigin: 'left', height: '100%', borderRadius: 4, backgroundColor: colors.chart },
  summary: { ...cardSurface, padding: 18, gap: 12 },
  rateRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  rateLabel: { fontSize: 16, lineHeight: 26, fontWeight: '500', color: colors.ink },
  rate: { fontSize: 32, lineHeight: 44, fontWeight: '600', color: colors.action, fontVariant: ['tabular-nums'] },
  meterBone: { height: 8, borderRadius: 4 },
  counts: { flexDirection: 'row', marginTop: 4 },
  count: { flex: 1, alignItems: 'center' },
  number: { fontSize: 20, lineHeight: 30, fontWeight: '600', fontVariant: ['tabular-nums'] },
  presentNumber: { color: colors.action },
  lateNumber: { color: colors.warning },
  absentNumber: { color: colors.danger },
  leaveNumber: { color: colors.ink },
  zero: { color: colors.muted, fontWeight: '400' },
  countLabel: { fontSize: 13, lineHeight: 21, color: colors.muted },
  note: { borderTopWidth: 1, borderColor: colors.border, paddingTop: 10 },
  noteText: { fontSize: 13, lineHeight: 21, color: colors.muted },
  // จอแคบหรือตัวหนังสือใหญ่ คำอธิบายลงบรรทัดใหม่
  missed: { borderTopWidth: 1, borderColor: colors.border, paddingTop: 10, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 },
  missedCount: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.ink, fontVariant: ['tabular-nums'] },
  missedNote: { fontSize: 14, lineHeight: 22, color: colors.muted },
  examsNote: { width: '100%' },
  warning: { color: colors.warning },
  danger: { color: colors.danger, fontWeight: '500' },
}));
