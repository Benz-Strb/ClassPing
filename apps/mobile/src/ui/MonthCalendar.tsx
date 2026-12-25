import { useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { dayOf, longDate, monthTitle, monthWeeks, WEEKDAYS_SHORT } from '../lib/agenda';
import { useT } from '../lib/preferences';
import { AppIcon } from './AppIcon';
import { Pressable, Text } from './primitives';
import { useTurn } from './swipe';
import { themed, useTheme } from './theme';

const shift = (month: string, by: number) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + by, 1)).toISOString().slice(0, 7);

type Props = { value: string | null; onChange: (day: string | null) => void } & (
  // กดได้เฉพาะวันที่มีรายการ
  | { marks: Map<string, number>; countLabel: (count: number) => string; min?: undefined }
  // กดได้ทุกวันตั้งแต่ min
  | { marks?: undefined; countLabel?: undefined; min?: string }
);

// กดวันเดิมซ้ำคือเลิกเลือก
export function MonthCalendar({ value, marks, countLabel, min, onChange }: Props) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const days = marks && [...marks.keys(), ...(value ? [value] : [])].sort();
  const first = (days ? days[0] : min)?.slice(0, 7) ?? '';
  const last = days ? days.at(-1)?.slice(0, 7) ?? '' : '9999-12';
  const [turned, setTurned] = useState<string | null>(null);
  const wanted = turned ?? value?.slice(0, 7) ?? (marks ? last : min?.slice(0, 7) || dayOf(Date.now()).slice(0, 7));
  // ตัวกรองอื่นเปลี่ยนแล้วช่วงเดือนอาจแคบลง
  const month = wanted < first ? first : wanted > last ? last : wanted;
  const can = (by: -1 | 1) => by < 0 ? month > first : month < last;
  const { x, handlers } = useTurn({ can, onTurn: by => setTurned(shift(month, by)) });
  if (!month) return null;
  const step = (by: -1 | 1, label: string) => can(by)
    ? <Pressable accessibilityLabel={t(label)} onPress={() => setTurned(shift(month, by))} style={styles.step}><View style={by < 0 && styles.flipped}><AppIcon name="chevron" size={20} color={colors.ink} /></View></Pressable>
    : <View style={styles.step} />;
  return <View collapsable={false} {...handlers}>
    <View style={styles.head}>{step(-1, 'เดือนก่อน')}<Text accessibilityLiveRegion="polite" style={styles.title}>{t(monthTitle(month))}</Text>{step(1, 'เดือนถัดไป')}</View>
    <View style={styles.week}>{WEEKDAYS_SHORT.map(name => <Text key={name} maxFontSizeMultiplier={1.15} style={styles.weekday}>{t(name)}</Text>)}</View>
    <Animated.View style={{ transform: [{ translateX: x }] }}>{monthWeeks(month).map((week, index) => <View key={index} style={styles.week}>{week.map((day, at) => {
      if (!day) return <View key={at} style={styles.cell} />;
      const count = marks?.get(day) ?? 0;
      const open = marks ? count > 0 : !min || day >= min;
      const selected = day === value;
      const number = Number(day.slice(8));
      if (!open && !selected) return <View key={at} style={styles.cell}><Text maxFontSizeMultiplier={1.2} style={[styles.number, styles.quiet]}>{number}</Text></View>;
      return <Pressable key={at} accessibilityLabel={countLabel ? `${t(longDate(day))}, ${t(countLabel(count))}` : t(longDate(day))} accessibilityState={{ selected }} onPress={() => onChange(selected ? null : day)} style={styles.cell}>
        <View style={[styles.day, count > 0 && styles.busy, selected && styles.selected]}><Text maxFontSizeMultiplier={1.2} style={[styles.number, count > 0 && styles.marked, selected && styles.selectedText]}>{number}</Text></View>
      </Pressable>;
    })}</View>)}</Animated.View>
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
  day: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  busy: { backgroundColor: colors.selected },
  selected: { backgroundColor: colors.fill },
  number: { fontSize: 15, lineHeight: 23, fontVariant: ['tabular-nums'] },
  // กดไม่ได้ ต้องจางกว่าวันที่กดได้ชัดเจน
  quiet: { color: colors.muted, opacity: 0.45 },
  marked: { fontWeight: '600', color: colors.onSelected },
  selectedText: { color: colors.onAction },
}));
