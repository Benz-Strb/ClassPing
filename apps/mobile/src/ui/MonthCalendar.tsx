import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { longDate, monthTitle, monthWeeks, WEEKDAYS_SHORT } from '../lib/agenda';
import { useT } from '../lib/preferences';
import { AppIcon } from './AppIcon';
import { Pressable, Text } from './primitives';
import { themed, useTheme } from './theme';

const shift = (month: string, by: number) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + by, 1)).toISOString().slice(0, 7);

// ปฏิทินที่กดได้เฉพาะวันที่มีรายการ กดวันเดิมซ้ำคือเลิกเลือก
export function MonthCalendar({ value, marks, countLabel, onChange }: { value: string | null; countLabel: (count: number) => string; marks: Map<string, number>; onChange: (day: string | null) => void }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const days = [...marks.keys(), ...(value ? [value] : [])].sort();
  const first = days[0]?.slice(0, 7) ?? '';
  const last = days.at(-1)?.slice(0, 7) ?? '';
  const [turned, setTurned] = useState<string | null>(null);
  const wanted = turned ?? value?.slice(0, 7) ?? last;
  // ตัวกรองอื่นเปลี่ยนแล้วช่วงเดือนอาจแคบลง
  const month = wanted < first ? first : wanted > last ? last : wanted;
  if (!month) return null;
  const step = (by: -1 | 1, label: string) => (by < 0 ? month > first : month < last)
    ? <Pressable accessibilityLabel={t(label)} onPress={() => setTurned(shift(month, by))} style={styles.step}><View style={by < 0 && styles.flipped}><AppIcon name="chevron" size={20} color={colors.ink} /></View></Pressable>
    : <View style={styles.step} />;
  return <View>
    <View style={styles.head}>{step(-1, 'เดือนก่อน')}<Text accessibilityLiveRegion="polite" style={styles.title}>{t(monthTitle(month))}</Text>{step(1, 'เดือนถัดไป')}</View>
    <View style={styles.week}>{WEEKDAYS_SHORT.map(name => <Text key={name} maxFontSizeMultiplier={1.15} style={styles.weekday}>{t(name)}</Text>)}</View>
    {monthWeeks(month).map((week, index) => <View key={index} style={styles.week}>{week.map((day, at) => {
      if (!day) return <View key={at} style={styles.cell} />;
      const count = marks.get(day) ?? 0;
      const selected = day === value;
      const number = Number(day.slice(8));
      if (!count && !selected) return <View key={at} style={styles.cell}><Text maxFontSizeMultiplier={1.2} style={[styles.number, styles.quiet]}>{number}</Text></View>;
      return <Pressable key={at} accessibilityLabel={`${t(longDate(day))}, ${t(countLabel(count))}`} accessibilityState={{ selected }} onPress={() => onChange(selected ? null : day)} style={styles.cell}>
        <View style={[styles.day, selected && styles.selected]}><Text maxFontSizeMultiplier={1.2} style={[styles.number, styles.marked, selected && styles.selectedText]}>{number}</Text></View>
      </Pressable>;
    })}</View>)}
  </View>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  step: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  flipped: { transform: [{ rotate: '180deg' }] },
  title: { fontSize: 16, lineHeight: 25, fontWeight: '600' },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, fontSize: 12, lineHeight: 24, color: colors.muted, textAlign: 'center' },
  cell: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  day: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.selected },
  selected: { backgroundColor: colors.fill },
  number: { fontSize: 15, lineHeight: 23, fontVariant: ['tabular-nums'] },
  quiet: { color: colors.muted },
  marked: { fontWeight: '600', color: colors.onSelected },
  selectedText: { color: colors.onAction },
}));
