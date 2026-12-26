import { StyleSheet } from 'react-native';
import { HISTORY_STATUS, type AttendedSession } from '../lib/attendance';
import { useT } from '../lib/preferences';
import { Text } from './primitives';
import { themed } from './theme';

// ผลเช็กชื่อของคาบ มีเวลาเมื่อใส่ at
export function ResultChip({ status, at }: { status: AttendedSession['status']; at?: string | null }) {
  const t = useT();
  const styles = useStyles();
  return <Text maxFontSizeMultiplier={1.4} style={[styles.chip, styles[status]]}>{[t(HISTORY_STATUS[status]), at].filter(Boolean).join(' ')}</Text>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  chip: { fontSize: 13, lineHeight: 21, fontWeight: '500', borderRadius: 999, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 3, fontVariant: ['tabular-nums'] },
  present: { color: colors.onSelected, backgroundColor: colors.selected },
  late: { color: colors.warning, backgroundColor: colors.warningBg },
  absent: { color: colors.danger, backgroundColor: colors.dangerBg },
  leave: { color: colors.muted, backgroundColor: colors.border },
  pending: { color: colors.ink, backgroundColor: colors.background },
  // ยังไม่มีผลไม่ต้องเด่นเท่าผลจริง
  unrecorded: { color: colors.muted, fontWeight: '400', paddingHorizontal: 0 },
}));
