import { useRef, useState, type ComponentRef, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import { formatBuddhistDate } from '../lib/attendance';
import { DOCUMENT_FIELDS, setDocumentDate, type DocumentDateKey, type DocumentDetails } from '../lib/leave';
import { useT } from '../lib/preferences';
import { AppIcon } from '../ui/AppIcon';
import { MonthCalendar } from '../ui/MonthCalendar';
import { Popover } from '../ui/Popover';
import { Pressable, Text, TextInput } from '../ui/primitives';
import { themed, useTheme } from '../ui/theme';

type Box = ComponentRef<typeof View>;
const LABEL = Object.fromEntries(DOCUMENT_FIELDS) as Record<keyof DocumentDetails, string>;

// ข้อมูลที่อ่านได้จากหลักฐาน แก้เองได้ วันที่เลือกจากปฏิทิน
export function LeaveDocumentFields({ value, disabled, onChange }: { value: DocumentDetails; disabled: boolean; onChange: (value: DocumentDetails) => void }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [picking, setPicking] = useState<DocumentDateKey>('documentDate');
  const [wanted, setOpen] = useState(false);
  const open = wanted && !disabled;
  const boxes: Record<DocumentDateKey, RefObject<Box | null>> = { documentDate: useRef<Box>(null), leaveStartDate: useRef<Box>(null), leaveEndDate: useRef<Box>(null) };
  const pick = (day: string) => { onChange(setDocumentDate(value, picking, day)); setOpen(false); };

  const field = (key: DocumentDateKey) => {
    // วันสิ้นสุดนับจากวันเริ่ม เลือกวันเริ่มก่อน
    const waiting = key === 'leaveEndDate' && !value.leaveStartDate && !value.leaveEndDate;
    const off = disabled || waiting;
    const shown = value[key] ? t(formatBuddhistDate(value[key])) : t(waiting ? 'เลือกวันเริ่มก่อน' : 'เลือกวันที่');
    return <View key={key} style={styles.field}>
      <Text style={styles.label}>{t(LABEL[key])}</Text>
      <Pressable ref={boxes[key]} disabled={off} accessibilityLabel={`${t(LABEL[key])}, ${shown}`} accessibilityState={{ expanded: open && picking === key, disabled: off }}
        onPress={() => { setPicking(key); setOpen(true); }} style={[styles.date, open && picking === key && styles.active]}>
        <Text style={[styles.dateText, !value[key] && styles.empty]}>{shown}</Text>
        <AppIcon name="calendar" size={18} color={off ? colors.muted : colors.action} />
      </Pressable>
    </View>;
  };

  return <>
    <View style={styles.wide}>
      <Text style={styles.label}>{t(LABEL.facility)}</Text>
      <TextInput accessibilityLabel={t(LABEL.facility)} value={value.facility} maxLength={200} editable={!disabled}
        placeholder={t('ชื่อโรงพยาบาลหรือคลินิก')} onChangeText={facility => onChange({ ...value, facility })} style={styles.input} />
    </View>
    <View style={styles.row}>{field('documentDate')}</View>
    <View style={styles.row}>{field('leaveStartDate')}{field('leaveEndDate')}</View>
    <Popover open={open} anchor={boxes[picking]} minWidth={326} onClose={() => setOpen(false)}><View style={styles.calendar}>
      <View style={styles.month}><MonthCalendar value={value[picking] || null} min={picking === 'leaveEndDate' ? value.leaveStartDate : undefined} onChange={day => pick(day ?? '')} /></View>
      {!!value[picking] && <Pressable style={styles.clear} onPress={() => pick('')}><Text style={styles.clearText}>{t('ล้างวันที่')}</Text></Pressable>}
    </View></Popover>
  </>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  wide: { gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  field: { flexGrow: 1, flexBasis: 130, minWidth: 0, gap: 8 },
  label: { fontSize: 14, lineHeight: 22, fontWeight: '500' },
  input: { minHeight: 52, borderWidth: 1, borderColor: colors.outline },
  date: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.outline, borderRadius: 12, backgroundColor: colors.surface },
  active: { borderColor: colors.action },
  dateText: { flex: 1, fontSize: 14, lineHeight: 22 },
  empty: { color: colors.muted },
  calendar: { padding: 8 },
  // เผื่อเดือนที่มี 6 แถว เปลี่ยนเดือนแล้วกล่องไม่ขยับ
  month: { minHeight: 348 },
  clear: { alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  clearText: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.action },
}));
