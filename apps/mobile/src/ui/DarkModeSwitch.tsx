import { useRef, type ComponentRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useScheme, useT } from '../lib/preferences';
import { AppIcon } from './AppIcon';
import { changeLook } from './LookChange';
import { useSlide } from './motion';
import { Pressable, Text } from './primitives';
import { themed, useTheme } from './theme';
import { measureOnScreen } from './screen';

const TRAVEL = 20;

export function DarkModeSwitch() {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useT();
  const dark = useScheme() === 'dark';
  const track = useRef<ComponentRef<typeof View>>(null);
  const toggle = () => track.current && measureOnScreen(track.current, (x, y, width, height) => changeLook({ scheme: dark ? 'light' : 'dark' }, { x: x + width / 2, y: y + height / 2 }));
  const slide = useSlide(dark ? 1 : 0);
  return <Pressable still accessibilityRole="switch" accessibilityLabel={t('โหมดมืด')} accessibilityState={{ checked: dark }} onPress={toggle} style={styles.row}>
    <AppIcon name="moon" size={18} color={colors.muted} />
    <Text style={styles.label}>{t('โหมดมืด')}</Text>
    <View ref={track} collapsable={false} style={[styles.track, dark && styles.trackOn]}>
      <Animated.View style={[styles.thumb, { transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [0, TRAVEL] }) }] }]} />
    </View>
  </Pressable>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { flex: 1, fontSize: 15, fontWeight: '500' },
  track: { width: 50, height: 30, borderRadius: 15, padding: 3, backgroundColor: colors.outline },
  trackOn: { backgroundColor: colors.fill },
  thumb: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF' },
}));
