import { Animated, StyleSheet, View } from 'react-native';
import { useDragSelect } from './drag-select';
import { Pressable, Text } from './primitives';
import { themed } from './theme';

const PAD = 4;

// แถบเลือกที่พื้นหลังเลื่อนไปหาตัวที่กด หรือลากตามนิ้วได้
export function Segmented<Key extends string>({ role = 'tab', label, items, value, onChange }: {
  role?: 'tab' | 'radio'; label?: string; items: readonly { key: Key; label: string }[]; value: Key; onChange: (key: Key) => void;
}) {
  const styles = useStyles();
  const { track, pill, shown, press } = useDragSelect({ count: items.length, index: items.findIndex(item => item.key === value), pad: PAD, onPick: index => onChange(items[index].key) });
  return <View accessibilityRole={role === 'tab' ? 'tablist' : 'radiogroup'} accessibilityLabel={label} style={[styles.track, role === 'radio' && styles.quiet]} {...track}>
    {pill && <Animated.View pointerEvents="none" style={[styles.pill, pill]} />}
    {items.map((item, index) => {
      const selected = item.key === value;
      return <Pressable key={item.key} still accessibilityRole={role} accessibilityState={role === 'tab' ? { selected } : { checked: selected }} onPress={() => press(index)} style={styles.option}>
        <Text maxFontSizeMultiplier={1.6} style={[styles.label, index === shown && styles.selected]}>{item.label}</Text>
      </Pressable>;
    })}
  </View>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  track: { flexDirection: 'row', padding: PAD, borderRadius: 14, backgroundColor: colors.selected },
  quiet: { backgroundColor: colors.background },
  pill: { position: 'absolute', top: PAD, bottom: PAD, left: PAD, borderRadius: 10, backgroundColor: colors.raised, boxShadow: '0 2px 5px rgba(22,42,62,0.12)' },
  option: { flex: 1, minHeight: 48, paddingHorizontal: 8, paddingVertical: 8, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 15, lineHeight: 23, color: colors.muted, textAlign: 'center' },
  selected: { color: colors.action, fontWeight: '600' },
}));
