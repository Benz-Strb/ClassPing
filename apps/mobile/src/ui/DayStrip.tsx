import { useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { longDate, WEEKDAYS_SHORT, weekdayOf } from '../lib/agenda';
import { useT } from '../lib/preferences';
import { useSlide } from './motion';
import { Pressable, Text } from './primitives';
import { themed } from './theme';

const PAD = 4;

// สัปดาห์นี้ตั้งแต่อาทิตย์ถึงเสาร์ พอดีความกว้างจอ จุดใต้วันที่คือวันที่มีเรียนหรือสอบ
export function DayStrip({ days, today, value, counts, onChange }: { days: string[]; today: string; value: string; counts: Map<string, number>; onChange: (day: string) => void }) {
  const t = useT();
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const step = Math.max(0, (width - PAD * 2) / days.length);
  const slide = useSlide(Math.max(0, days.indexOf(value)));
  return <View accessibilityRole="tablist" style={styles.track} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {step > 0 && <Animated.View pointerEvents="none" style={[styles.pill, { width: step, transform: [{ translateX: Animated.multiply(slide, step) }] }]} />}
    {days.map(day => {
      const selected = day === value;
      const count = counts.get(day) ?? 0;
      return <Pressable key={day} still accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={`${t(longDate(day))}, ${t(count ? `${count} คาบ` : 'ไม่มีคาบ')}`} onPress={() => onChange(day)} style={styles.day}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={[styles.weekday, day === today && styles.today, selected && styles.selected]}>{t(day === today ? 'วันนี้' : WEEKDAYS_SHORT[weekdayOf(day)])}</Text>
        <Text maxFontSizeMultiplier={1.3} style={[styles.date, day < today && styles.past, day === today && styles.today, selected && styles.selected]}>{Number(day.slice(8))}</Text>
        <View style={[styles.dot, count > 0 && styles.busy, count > 0 && selected && styles.busySelected]} />
      </Pressable>;
    })}
  </View>;
}

const useStyles = themed(({ colors, cardSurface }) => StyleSheet.create({
  track: { ...cardSurface, borderWidth: 0, flexDirection: 'row', padding: PAD, borderRadius: 16 },
  pill: { position: 'absolute', top: PAD, bottom: PAD, left: PAD, borderRadius: 12, backgroundColor: colors.selected },
  day: { flex: 1, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 1, paddingVertical: 6 },
  weekday: { fontSize: 12, lineHeight: 18, color: colors.muted },
  date: { fontSize: 17, lineHeight: 24, fontWeight: '500', color: colors.ink, fontVariant: ['tabular-nums'] },
  past: { color: colors.muted },
  today: { color: colors.action, fontWeight: '600' },
  selected: { color: colors.onSelected, fontWeight: '600' },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 2 },
  busy: { backgroundColor: colors.outline },
  busySelected: { backgroundColor: colors.action },
}));
