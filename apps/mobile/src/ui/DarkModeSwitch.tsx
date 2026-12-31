import { useRef, type ComponentRef } from 'react';
import { StyleSheet, type View } from 'react-native';
import { useScheme, useT } from '../lib/preferences';
import { AppIcon } from './AppIcon';
import { changeLook } from './LookChange';
import { Pressable, Text } from './primitives';
import { SwitchTrack } from './SwitchTrack';
import { themed, useTheme } from './theme';
import { measureOnScreen } from './screen';

export function DarkModeSwitch() {
  const styles = useStyles();
  const { colors } = useTheme();
  const t = useT();
  const dark = useScheme() === 'dark';
  const track = useRef<ComponentRef<typeof View>>(null);
  const toggle = () => track.current && measureOnScreen(track.current, (x, y, width, height) => changeLook({ scheme: dark ? 'light' : 'dark' }, { x: x + width / 2, y: y + height / 2 }));
  return <Pressable still accessibilityRole="switch" accessibilityLabel={t('โหมดมืด')} accessibilityState={{ checked: dark }} onPress={toggle} style={styles.row}>
    <AppIcon name="moon" size={18} color={colors.muted} />
    <Text style={styles.label}>{t('โหมดมืด')}</Text>
    <SwitchTrack ref={track} on={dark} />
  </Pressable>;
}

const useStyles = themed(() => StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { flex: 1, fontSize: 15, fontWeight: '500' },
}));
