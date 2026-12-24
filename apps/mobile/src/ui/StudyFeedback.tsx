import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useEnter, useReducedMotion } from './motion';
import { themed } from './theme';

export function StudySkeleton({ label }: { label: string }) {
  const styles = useStyles();
  const reduced = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduced) return;
    const animation = Animated.loop(Animated.sequence([0.45, 1].map(toValue =>
      Animated.timing(pulse, { toValue, duration: 850, easing: Easing.inOut(Easing.sin), useNativeDriver: true }))));
    animation.start();
    return () => { animation.stop(); pulse.setValue(1); };
  }, [pulse, reduced]);
  return <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{busy: true}} style={[styles.group, { opacity: pulse }]}>
    <View style={[styles.line, {width: '45%'}]} />
    <View style={[styles.line, {width: '85%'}]} />
    <View style={[styles.line, {width: '65%'}]} />
  </Animated.View>;
}

export function AttendanceMeter({ rate, confirmed }: { rate: number; confirmed: number }) {
  const styles = useStyles();
  const grow = useEnter({ order: 3, duration: 800 });
  if (confirmed <= 0 || !Number.isFinite(rate)) return null;
  return <View accessible={false} style={styles.track}>
    <Animated.View style={[styles.fill, { width: `${Math.min(100, Math.max(0, rate))}%`, transform: [{ scaleX: grow }] }]} />
  </View>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  group: { gap: 10, width: '100%', paddingVertical: 10 },
  line: { height: 12, borderRadius: 6, backgroundColor: colors.border },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.selected },
  fill: { transformOrigin: 'left', height: '100%', borderRadius: 4, backgroundColor: colors.chart },
}));
