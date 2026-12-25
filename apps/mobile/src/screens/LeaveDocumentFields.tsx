import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { formatBuddhistDate } from '../lib/attendance';
import { DOCUMENT_FIELDS, setDocumentDate, type DocumentDateKey, type DocumentDetails } from '../lib/leave';
import { useT } from '../lib/preferences';
import { AppIcon } from '../ui/AppIcon';
import { MonthCalendar } from '../ui/MonthCalendar';
import { Reveal } from '../ui/motion';
import { Pressable, Text, TextInput } from '../ui/primitives';
import { themed, useTheme } from '../ui/theme';

const LABEL = Object.fromEntries(DOCUMENT_FIELDS) as Record<keyof DocumentDetails, string>;

// ข้อมูลที่อ่านได้จากหลักฐาน แก้เองได้ วันที่เลือกจากปฏิทิน
export function LeaveDocumentFields({ value, disabled, onChange }: { value: DocumentDetails; disabled: boolean; onChange: (value: DocumentDetails) => void }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState<DocumentDateKey | null>(null);

  const field = (key: DocumentDateKey) => {
    // วันสิ้นสุดนับจากวันเริ่ม เลือกวันเริ่มก่อน
    const waiting = key === 'leaveEndDate' && !value.leaveStartDate && !value.leaveEndDate;
    const off = disabled || waiting;
    const shown = value[key] ? t(formatBuddhistDate(value[key])) : t(waiting ? 'เลือกวันเริ่มก่อน' : 'เลือกวันที่');
    return <View key={key} style={styles.field}>
      <Text style={styles.label}>{t(LABEL[key])}</Text>
      <Pressable disabled={off} accessibilityLabel={`${t(LABEL[key])}, ${shown}`} accessibilityState={{ expanded: open === key, disabled: off }}
        onPress={() => setOpen(open === key ? null : key)} style={[styles.date, open === key && styles.active]}>
        <Text style={[styles.dateText, !value[key] && styles.empty]}>{shown}</Text>
        <AppIcon name="calendar" size={18} color={off ? colors.muted : colors.action} />
      </Pressable>
    </View>;
  };
  const calendar = (...keys: DocumentDateKey[]) => open && keys.includes(open) && !disabled && <Reveal key={open} rise={-8} style={styles.calendar}>
    <MonthCalendar value={value[open] || null} min={open === 'leaveEndDate' ? value.leaveStartDate : undefined}
      onChange={day => { onChange(setDocumentDate(value, open, day ?? '')); setOpen(null); }} />
    {!!value[open] && <Pressable style={styles.clear} onPress={() => { onChange(setDocumentDate(value, open, '')); setOpen(null); }}><Text style={styles.clearText}>{t('ล้างวันที่')}</Text></Pressable>}
  </Reveal>;

  return <>
    <View style={styles.wide}>
      <Text style={styles.label}>{t(LABEL.facility)}</Text>
      <TextInput accessibilityLabel={t(LABEL.facility)} value={value.facility} maxLength={200} editable={!disabled}
        placeholder={t('ชื่อโรงพยาบาลหรือคลินิก')} onChangeText={facility => onChange({ ...value, facility })} style={styles.input} />
    </View>
    <View style={styles.row}>{field('documentDate')}</View>
    {calendar('documentDate')}
    <View style={styles.row}>{field('leaveStartDate')}{field('leaveEndDate')}</View>
    {calendar('leaveStartDate', 'leaveEndDate')}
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
  calendar: { padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  clear: { alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  clearText: { fontSize: 14, lineHeight: 22, fontWeight: '500', color: colors.action },
}));
