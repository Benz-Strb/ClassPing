import { StyleSheet, View } from 'react-native';
import { themed } from './theme';

export function StudySkeleton({ label }: { label: string }) {
  const styles = useStyles();
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{busy: true}} style={styles.group}>
    <View style={[styles.line, {width: '45%'}]} />
    <View style={[styles.line, {width: '85%'}]} />
    <View style={[styles.line, {width: '65%'}]} />
  </View>;
}

export function AttendanceMeter({ rate, confirmed }: { rate: number; confirmed: number }) {
  const styles = useStyles();
  if (confirmed <= 0 || !Number.isFinite(rate)) return null;
  return <View accessible={false} style={styles.track}>
    <View style={[styles.fill, {width: `${Math.min(100, Math.max(0, rate))}%`}]} />
  </View>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  group: { gap: 10, width: '100%', paddingVertical: 10 },
  line: { height: 12, borderRadius: 6, backgroundColor: colors.border },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.selected },
  fill: { height: '100%', borderRadius: 4, backgroundColor: colors.fill },
}));
