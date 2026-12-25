import { useRef, useState, type ComponentRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSlide } from './motion';
import { Popover } from './Popover';
import { Pressable, Text } from './primitives';
import { themed, useTheme } from './theme';

interface Props {
  label: string;
  placeholder: string;
  value: string | null;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function SelectField({ label, placeholder, value, options, onChange, disabled }: Props) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [wanted, setOpen] = useState(false);
  const open = wanted && !disabled;
  const trigger = useRef<ComponentRef<typeof View>>(null);
  const turn = useSlide(open ? 1 : 0);
  const selected = options.find(option => option.value === value);
  return <View style={styles.group}>
    <Text style={styles.label}>{label}</Text>
    <Pressable ref={trigger} accessibilityRole="combobox" accessibilityLabel={label}
      accessibilityState={{ expanded: open, disabled }} disabled={disabled}
      onPress={() => setOpen(true)}
      style={[styles.trigger, open && styles.active]}>
      <Text style={[styles.value, !selected && styles.placeholder]}>{selected?.label ?? placeholder}</Text>
      <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) }] }}><Svg width={20} height={20} viewBox="0 0 24 24" accessibilityElementsHidden>
        <Path d="m6 9 6 6 6-6" stroke={colors.action} strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </Svg></Animated.View>
    </Pressable>
    <Popover open={open} anchor={trigger} maxHeight={320} onClose={() => setOpen(false)}><View accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map(option => <Pressable still key={option.value} accessibilityRole="radio"
        accessibilityState={{ checked: option.value === value }}
        style={[styles.option, option.value === value && styles.selected]}
        onPress={() => { onChange(option.value); setOpen(false); }}>
        <Text style={option.value === value && styles.selectedText}>{option.label}</Text>
      </Pressable>)}
    </View></Popover>
  </View>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  group: { gap: 8 },
  label: { fontSize: 14, fontWeight: '500', color: colors.ink },
  trigger: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderColor: colors.outline, borderRadius: 12, backgroundColor: colors.surface },
  active: { borderColor: colors.action },
  value: { flex: 1 },
  placeholder: { color: colors.muted },
  option: { minHeight: 52, padding: 12, justifyContent: 'center' },
  selected: { backgroundColor: colors.selected },
  selectedText: { color: colors.identity, fontWeight: '500' },
}));
