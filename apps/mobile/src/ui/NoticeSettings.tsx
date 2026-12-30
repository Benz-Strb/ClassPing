import { useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { loadTopics, saveTopics, type Topic } from '../lib/notices';
import { useT } from '../lib/preferences';
import type { Push } from '../lib/use-push';
import { AppIcon, type AppIconName } from './AppIcon';
import { Pressable, Text } from './primitives';
import { Bone } from './Skeleton';
import { SwitchTrack } from './SwitchTrack';
import { themed, useTheme } from './theme';

const TOPICS: { topic: Topic; label: string; icon: AppIconName }[] = [
  { topic: 'checkin', label: 'เช็กชื่อแล้ว', icon: 'check' },
  { topic: 'leave', label: 'ผลใบลา', icon: 'file' },
  { topic: 'class', label: 'คาบเรียนเปลี่ยน', icon: 'calendar' },
  { topic: 'exam', label: 'สอบ', icon: 'book' },
];

export function NoticeSettings({ active, refreshTick, push }: { active: boolean; refreshTick: number; push: Push }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [off, setOff] = useState<Topic[] | null>(null);
  const [failed, setFailed] = useState<'load' | 'save' | null>(null);
  const [reload, setReload] = useState(0);
  // ค่าที่เซิร์ฟเวอร์เก็บไว้ล่าสุด และจำนวนครั้งที่กด ผลของครั้งเก่าไม่ทับครั้งใหม่
  const saved = useRef<Topic[]>([]);
  const presses = useRef(0);

  useEffect(() => {
    if (!active) return;
    let current = true;
    const before = presses.current;
    loadTopics().then((next) => {
      if (!current || before !== presses.current) return;
      saved.current = next;
      setOff(next);
      setFailed(null);
    }).catch(() => { if (current && before === presses.current) setFailed('load'); });
    return () => { current = false; };
  }, [active, refreshTick, reload]);

  const toggle = (topic: Topic) => {
    if (!off) return;
    const next = off.includes(topic) ? off.filter(item => item !== topic) : [...off, topic];
    const press = presses.current += 1;
    setOff(next);
    setFailed(null);
    saveTopics(next).then(() => { saved.current = next; }).catch(() => {
      if (press !== presses.current) return;
      setOff(saved.current);
      setFailed('save');
    });
  };

  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.title}>{t('แจ้งเตือนเรื่อง')}</Text>
    {push.state === 'none' && <Text style={styles.note}>{t('เครื่องนี้ไม่มีข้อความเด้ง ดูได้ที่กระดิ่งในหน้าตารางเรียน')}</Text>}
    {(push.state === 'ask' || push.state === 'blocked') && <View style={styles.closed}>
      <Text style={styles.closedText}>{t('เครื่องนี้ยังไม่เปิดแจ้งเตือน')}</Text>
      <Pressable style={styles.open} onPress={push.state === 'ask' ? push.ask : () => void Linking.openSettings()}><Text style={styles.openText}>{t(push.state === 'ask' ? 'เปิด' : 'ไปที่ตั้งค่า')}</Text></Pressable>
    </View>}
    {TOPICS.map(({ topic, label, icon }, index) => {
      const on = !!off && !off.includes(topic);
      return <Pressable key={topic} still bare disabled={!off} accessibilityRole="switch" accessibilityLabel={t(label)} aria-checked={on} onPress={() => toggle(topic)} style={[styles.row, index > 0 && styles.divided]}>
        <AppIcon name={icon} size={18} color={colors.muted} />
        <Text style={styles.label}>{t(label)}</Text>
        {off ? <SwitchTrack on={on} /> : <Bone style={styles.bone} />}
      </Pressable>;
    })}
    {failed && <View style={styles.failed}>
      <Text accessibilityRole="alert" style={styles.failedText}>{t(failed === 'load' ? 'โหลดการตั้งค่าไม่สำเร็จ' : 'บันทึกไม่สำเร็จ ลองใหม่')}</Text>
      {failed === 'load' && <Pressable style={styles.open} onPress={() => setReload(value => value + 1)}><Text style={styles.openText}>{t('ลองใหม่')}</Text></Pressable>}
    </View>}
  </View>;
}

const useStyles = themed(({ colors, cardSurface, workspace }) => StyleSheet.create({
  card: { ...cardSurface, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 4 },
  title: { fontSize: 15, lineHeight: 24, fontWeight: '600' },
  note: { fontSize: 14, lineHeight: 22, color: colors.muted, marginTop: 2 },
  closed: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, rowGap: 8, marginTop: 10, marginBottom: 6, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, borderRadius: 12, backgroundColor: workspace.tint },
  closedText: { flexShrink: 1, fontSize: 14, lineHeight: 22, color: colors.ink },
  open: { minHeight: 48, paddingHorizontal: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  openText: { fontSize: 14, lineHeight: 22, fontWeight: '600', color: colors.action },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10 },
  divided: { borderTopWidth: 1, borderColor: workspace.divider },
  label: { flex: 1, fontSize: 15, fontWeight: '500' },
  bone: { width: 50, height: 30, borderRadius: 15 },
  failed: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, minHeight: 48, borderTopWidth: 1, borderColor: workspace.divider },
  failedText: { flexShrink: 1, fontSize: 14, lineHeight: 22, color: colors.danger },
}));
