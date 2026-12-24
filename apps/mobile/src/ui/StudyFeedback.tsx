import { Animated, StyleSheet, View } from 'react-native';
import { useEnter } from './motion';
import { themed } from './theme';

export function AttendanceMeter({ rate, confirmed }: { rate: number; confirmed: number }) {
  const styles = useStyles();
  const grow = useEnter({ order: 3, duration: 800 });
  if (confirmed <= 0 || !Number.isFinite(rate)) return null;
  return <View accessible={false} style={styles.track}>
    <Animated.View style={[styles.fill, { width: `${Math.min(100, Math.max(0, rate))}%`, transform: [{ scaleX: grow }] }]} />
  </View>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  track: { height: 8, borderRadius: 4, backgroundColor: colors.selected },
  fill: { transformOrigin: 'left', height: '100%', borderRadius: 4, backgroundColor: colors.chart },
}));
