import { useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { dayOf, longDate, monthTitle, monthWeeks, WEEKDAYS_SHORT } from '../lib/agenda';
import { formatDays, inDays, pickDay, type DayRange } from '../lib/attendance';
import { useT } from '../lib/preferences';
import { AppIcon } from './AppIcon';
import { Pressable, Text } from './primitives';
import { useTurn } from './swipe';
import { themed, useTheme } from './theme';

const shift = (month: string, by: number) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + by, 1)).toISOString().slice(0, 7);

type Props =
  // เลือกเป็นช่วงได้ ตั้งแต่วันแรกถึงวันสุดท้ายที่มีรายการ
  | { value: DayRange | null; onChange: (days: DayRange | null) => void; marks: Map<string, number>; countLabel: (count: number) => string; min?: undefined }
  // เลือกวันเดียว กดได้ทุกวันตั้งแต่ min
  | { value: string | null; onChange: (day: string | null) => void; marks?: undefined; countLabel?: undefined; min?: string };

// กดวันเดิมซ้ำคือเลิกเลือก
export function MonthCalendar(props: Props) {
  const { marks, countLabel, min } = props;
  const range = typeof props.value === 'string' ? { from: props.value, to: props.value } : props.value;
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const days = marks && [...marks.keys(), ...(range ? [range.from, range.to] : [])].sort();
  const first = (days ? days[0] : min)?.slice(0, 7) ?? '';
  const last = days ? days.at(-1)?.slice(0, 7) ?? '' : '9999-12';
  const [turned, setTurned] = useState<string | null>(null);
  const wanted = turned ?? range?.to.slice(0, 7) ?? (marks ? last : min?.slice(0, 7) || dayOf(Date.now()).slice(0, 7));
  // ตัวกรองอื่นเปลี่ยนแล้วช่วงเดือนอาจแคบลง
  const month = wanted < first ? first : wanted > last ? last : wanted;
  const can = (by: -1 | 1) => by < 0 ? month > first : month < last;
  const { x, handlers } = useTurn({ can, onTurn: by => setTurned(shift(month, by)) });
  if (!month) return null;
  const step = (by: -1 | 1, label: string) => can(by)
    ? <Pressable accessibilityLabel={t(label)} onPress={() => setTurned(shift(month, by))} style={styles.step}><View style={by < 0 && styles.flipped}><AppIcon name="chevron" size={20} color={colors.ink} /></View></Pressable>
    : <View style={styles.step} />;
  const single = range?.from === range?.to;
  const pick = (day: string) => {
    // ช่วงข้ามเดือนได้ เลือกแล้วอยู่เดือนเดิม
    setTurned(month);
    if (props.marks) props.onChange(pickDay(props.value, day));
    else props.onChange(day === props.value ? null : day);
  };
  return <View collapsable={false} {...handlers}>
    {days && days[0] !== days.at(-1) && <Text accessibilityLiveRegion="polite" style={styles.hint}>{t(!range ? 'แตะหนึ่งวัน หรือสองวันเพื่อเลือกเป็นช่วง' : single ? `${formatDays(range)} · แตะอีกวันเพื่อเลือกเป็นช่วง` : formatDays(range))}</Text>}
    <View style={styles.head}>{step(-1, 'เดือนก่อน')}<Text accessibilityLiveRegion="polite" style={styles.title}>{t(monthTitle(month))}</Text>{step(1, 'เดือนถัดไป')}</View>
    <View style={styles.week}>{WEEKDAYS_SHORT.map(name => <Text key={name} maxFontSizeMultiplier={1.15} style={styles.weekday}>{t(name)}</Text>)}</View>
    <Animated.View style={{ transform: [{ translateX: x }] }}>{monthWeeks(month).map((week, index) => <View key={index} style={styles.week}>{week.map((day, at) => {
      if (!day) return <View key={at} style={styles.cell} />;
      const count = marks?.get(day) ?? 0;
      const open = days ? day >= days[0] && day <= days.at(-1)! : !min || day >= min;
      const selected = !!range && inDays(day, range);
      const end = day === range?.from || day === range?.to;
      // ช่วงที่จบต้นแถวหรือเริ่มท้ายแถวไม่มีอะไรให้เชื่อมในแถวนั้น
      const joined = selected && !single && !(at === 0 && day === range?.to) && !(at === 6 && day === range?.from);
      const number = Number(day.slice(8));
      if (!open && !selected) return <View key={at} style={styles.cell}><Text maxFontSizeMultiplier={1.2} style={[styles.number, styles.quiet]}>{number}</Text></View>;
      return <Pressable key={at} accessibilityLabel={countLabel && count ? `${t(longDate(day))}, ${t(countLabel(count))}` : t(longDate(day))} accessibilityState={{ selected }} onPress={() => pick(day)} style={styles.cell}>
        {joined && <View style={[styles.band, day === range?.from && styles.bandFrom, day === range?.to && styles.bandTo, at === 0 && styles.bandLeft, at === 6 && styles.bandRight]} />}
        {/* Android เติมสีให้กล่องที่ไม่เคยมีสีแล้วมุมโค้งหาย เริ่มมีสีเมื่อไหร่จึงสร้างกล่องใหม่ */}
        <View key={String(count > 0 || end)} style={[styles.day, count > 0 && styles.busy, end && styles.selected]}><Text maxFontSizeMultiplier={1.2} style={[styles.number, count > 0 && styles.marked, end && styles.selectedText]}>{number}</Text></View>
      </Pressable>;
    })}</View>)}</Animated.View>
  </View>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  hint: { fontSize: 14, lineHeight: 22 },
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
  // แถบเชื่อมวันแรกกับวันสุดท้าย เริ่มและจบที่กลางวงกลม เกินขวาไปนิดไม่ให้เห็นรอยต่อ
  band: { position: 'absolute', left: 0, right: -1, height: 38, backgroundColor: colors.selected },
  bandFrom: { left: '50%' },
  bandTo: { right: '50%' },
  bandLeft: { borderTopLeftRadius: 19, borderBottomLeftRadius: 19 },
  bandRight: { right: 0, borderTopRightRadius: 19, borderBottomRightRadius: 19 },
  number: { fontSize: 15, lineHeight: 23, fontVariant: ['tabular-nums'] },
  // กดไม่ได้ ต้องจางกว่าวันที่กดได้ชัดเจน
  quiet: { color: colors.muted, opacity: 0.45 },
  marked: { fontWeight: '600', color: colors.onSelected },
  selectedText: { color: colors.onAction },
}));
