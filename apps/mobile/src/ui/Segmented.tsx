import { useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useSlide } from './motion';
import { Pressable, Text } from './primitives';
import { themed } from './theme';

const PAD = 4;

// แถบเลือกที่พื้นหลังเลื่อนไปหาตัวที่กด
export function Segmented<Key extends string>({ role = 'tab', label, items, value, onChange }: {
  role?: 'tab' | 'radio'; label?: string; items: readonly { key: Key; label: string }[]; value: Key; onChange: (key: Key) => void;
}) {
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const slide = useSlide(items.findIndex(item => item.key === value));
  const step = Math.max(0, (width - PAD * 2) / items.length);
  return <View accessibilityRole={role === 'tab' ? 'tablist' : 'radiogroup'} accessibilityLabel={label} style={[styles.track, role === 'radio' && styles.quiet]} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {step > 0 && <Animated.View pointerEvents="none" style={[styles.pill, { width: step, transform: [{ translateX: Animated.multiply(slide, step) }] }]} />}
    {items.map(item => {
      const selected = item.key === value;
      return <Pressable key={item.key} still accessibilityRole={role} accessibilityState={role === 'tab' ? { selected } : { checked: selected }} onPress={() => onChange(item.key)} style={styles.option}>
        <Text maxFontSizeMultiplier={1.6} style={[styles.label, selected && styles.selected]}>{item.label}</Text>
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
