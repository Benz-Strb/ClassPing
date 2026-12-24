import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { setScheme, useScheme, useT } from '../lib/preferences';
import { AppIcon } from './AppIcon';
import { Pressable, Text } from './primitives';
import { themed, useTheme } from './theme';

const TRAVEL = 20;

export function DarkModeSwitch() {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useT();
  const dark = useScheme() === 'dark';
  const [slide] = useState(() => new Animated.Value(dark ? 1 : 0));
  useEffect(() => {
    const animation = Animated.timing(slide, { toValue: dark ? 1 : 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [dark, slide]);
  return <Pressable accessibilityRole="switch" accessibilityLabel={t('โหมดมืด')} accessibilityState={{ checked: dark }} onPress={() => setScheme(dark ? 'light' : 'dark')} style={styles.row}>
    <AppIcon name="moon" size={18} color={colors.muted} />
    <Text style={styles.label}>{t('โหมดมืด')}</Text>
    <Animated.View style={[styles.track, dark && styles.trackOn]}>
      <Animated.View style={[styles.thumb, { transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [0, TRAVEL] }) }] }]} />
    </Animated.View>
  </Pressable>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { flex: 1, fontSize: 15, fontWeight: '500' },
  track: { width: 50, height: 30, borderRadius: 15, padding: 3, backgroundColor: colors.outline },
  trackOn: { backgroundColor: colors.fill },
  thumb: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF' },
}));
