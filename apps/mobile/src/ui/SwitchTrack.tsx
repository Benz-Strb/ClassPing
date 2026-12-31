import { forwardRef, type ComponentRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useSlide } from './motion';
import { themed } from './theme';

const TRAVEL = 20;

export const SwitchTrack = forwardRef<ComponentRef<typeof View>, { on: boolean }>(function SwitchTrack({ on }, ref) {
  const styles = useStyles();
  const slide = useSlide(on ? 1 : 0);
  return <View ref={ref} collapsable={false} style={[styles.track, on && styles.trackOn]}>
    <Animated.View style={[styles.thumb, { transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [0, TRAVEL] }) }] }]} />
  </View>;
});

const useStyles = themed(({ colors }) => StyleSheet.create({
  track: { width: 50, height: 30, borderRadius: 15, padding: 3, backgroundColor: colors.outline },
  trackOn: { backgroundColor: colors.fill },
  thumb: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF' },
}));
