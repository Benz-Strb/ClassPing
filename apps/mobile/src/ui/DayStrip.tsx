import { Animated, StyleSheet, View } from 'react-native';
import { longDate, WEEKDAYS_SHORT, weekdayOf } from '../lib/agenda';
import { useT } from '../lib/preferences';
import { useDragSelect } from './drag-select';
import { Pressable, Text } from './primitives';
import { themed } from './theme';

const PAD = 4;

// สัปดาห์นี้ตั้งแต่อาทิตย์ถึงเสาร์ พอดีความกว้างจอ จุดใต้วันที่คือวันที่มีเรียนหรือสอบ
export function DayStrip({ days, today, value, counts, onChange }: { days: string[]; today: string; value: string; counts: Map<string, number>; onChange: (day: string) => void }) {
  const t = useT();
  const styles = useStyles();
  const { track, pill, shown, press } = useDragSelect({ count: days.length, index: Math.max(0, days.indexOf(value)), pad: PAD, onPick: index => onChange(days[index]) });
  return <View accessibilityRole="tablist" style={styles.track} {...track}>
    {pill && <Animated.View pointerEvents="none" style={[styles.pill, pill]} />}
    {days.map((day, index) => {
      const selected = index === shown;
      const count = counts.get(day) ?? 0;
      return <Pressable key={day} still accessibilityRole="tab" accessibilityState={{ selected: day === value }} accessibilityLabel={`${t(longDate(day))}, ${t(count ? `${count} คาบ` : 'ไม่มีคาบ')}`} onPress={() => press(index)} style={styles.day}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={[styles.weekday, day === today && styles.today, selected && styles.selected]}>{t(day === today ? 'วันนี้' : WEEKDAYS_SHORT[weekdayOf(day)])}</Text>
        <Text maxFontSizeMultiplier={1.3} style={[styles.date, day < today && styles.past, day === today && styles.today, selected && styles.selected]}>{Number(day.slice(8))}</Text>
        <View key={String(count > 0)} style={[styles.dot, count > 0 && styles.busy, count > 0 && selected && styles.busySelected]} />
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
