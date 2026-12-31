import AsyncStorage from '@react-native-async-storage/async-storage';
import { memo, useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { loadTopics, recallTopics, saveTopics, type Topic } from '../lib/notices';
import { useT } from '../lib/preferences';
import type { Push } from '../lib/use-push';
import { AppIcon, type AppIconName } from '../ui/AppIcon';
import { Band } from '../ui/Band';
import { Fold } from '../ui/Fold';
import { Pressable, ScrollView, Text } from '../ui/primitives';
import { Bone } from '../ui/Skeleton';
import { StackedPage } from '../ui/StackedPage';
import { SwitchTrack } from '../ui/SwitchTrack';
import { themed, useTheme } from '../ui/theme';

const TOPICS: { topic: Topic; label: string; icon: AppIconName }[] = [
  { topic: 'checkin', label: 'เช็กชื่อแล้ว', icon: 'check' },
  { topic: 'leave', label: 'ผลใบลา', icon: 'file' },
  { topic: 'class', label: 'คาบเรียนเปลี่ยน', icon: 'calendar' },
  { topic: 'exam', label: 'สอบ', icon: 'book' },
];
const EVERY = TOPICS.map(({ topic }) => topic);
const GAP = 16;

// เรื่องที่ปิดไว้ก่อนปิดทั้งหมด จำแยกตามคน เครื่องเดียวกันอาจใช้หลายคน
const keyOf = (userId: string) => `classping-notices-off-${userId}`;
async function lastChoice(userId: string): Promise<Topic[]> {
  try {
    const saved = JSON.parse(await AsyncStorage.getItem(keyOf(userId)) ?? '[]') as unknown;
    const off = Array.isArray(saved) ? EVERY.filter(topic => saved.includes(topic)) : [];
    return off.length < EVERY.length ? off : [];
  } catch { return []; }
}

export const NoticeSettingsScreen = memo(function NoticeSettingsScreen({ userId, active, refreshTick, push, onBack }: { userId: string; active: boolean; refreshTick: number; push: Push; onBack: () => void }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [off, setOff] = useState<Topic[] | null>(() => recallTopics() ?? null);
  const [failed, setFailed] = useState<'load' | 'save' | null>(null);
  const [reload, setReload] = useState(0);
  // ค่าที่เซิร์ฟเวอร์เก็บไว้ล่าสุด และจำนวนครั้งที่กด ผลของครั้งเก่าไม่ทับครั้งใหม่
  const saved = useRef<Topic[]>(off ?? []);
  const presses = useRef(0);
  const before = useRef<Topic[] | null>(null);

  useEffect(() => {
    if (!active) return;
    let current = true;
    const started = presses.current;
    loadTopics().then((next) => {
      if (!current || started !== presses.current) return;
      saved.current = next;
      setOff(next);
      setFailed(null);
    }).catch(() => { if (current && started === presses.current) setFailed('load'); });
    return () => { current = false; };
  }, [active, refreshTick, reload]);

  const allowed = push.state !== 'ask' && push.state !== 'blocked';
  const on = allowed && !!off && off.length < EVERY.length;

  const change = (next: Topic[]) => {
    if (off && off.length < EVERY.length && next.length === EVERY.length) {
      before.current = off;
      AsyncStorage.setItem(keyOf(userId), JSON.stringify(off)).catch(() => {});
    }
    const press = presses.current += 1;
    setOff(next);
    setFailed(null);
    saveTopics(next).then(() => { saved.current = next; }).catch(() => {
      if (press !== presses.current) return;
      setOff(saved.current);
      setFailed('save');
    });
  };
  const turnAll = async () => {
    if (!off) return;
    if (on) { change(EVERY); return; }
    if (off.length === EVERY.length) change(before.current ?? await lastChoice(userId));
    if (push.state === 'ask') await push.ask();
    if (push.state === 'blocked') await Linking.openSettings();
  };

  const row = (label: string, icon: AppIconName, checked: boolean, onPress: () => void, divided = false) => (
    <Pressable key={label} still bare disabled={!off} accessibilityRole="switch" accessibilityLabel={t(label)} aria-checked={checked} onPress={onPress} style={[styles.row, divided && styles.divided]}>
      <AppIcon name={icon} size={18} color={colors.muted} />
      <Text style={styles.label}>{t(label)}</Text>
      {off ? <SwitchTrack on={checked} /> : <Bone style={styles.bone} />}
    </Pressable>
  );

  return <StackedPage title={t('การแจ้งเตือน')} onBack={onBack}><ScrollView contentContainerStyle={styles.content}>
    <Band />
    <View style={styles.card}>
      {row('เปิดการแจ้งเตือน', 'bell', on, () => void turnAll())}
      {push.state === 'none' && <Text style={styles.note}>{t('เครื่องนี้ไม่มีข้อความเด้ง ดูได้ที่กระดิ่งในหน้าตารางเรียน')}</Text>}
      {failed && <View style={styles.failed}>
        <Text accessibilityRole="alert" style={styles.failedText}>{t(failed === 'load' ? 'โหลดการตั้งค่าไม่สำเร็จ' : 'บันทึกไม่สำเร็จ ลองใหม่')}</Text>
        {failed === 'load' && <Pressable style={styles.retry} onPress={() => setReload(value => value + 1)}><Text style={styles.retryText}>{t('ลองใหม่')}</Text></Pressable>}
      </View>}
    </View>
    <Fold open={allowed && (!off || on)} gap={GAP} style={styles.card}>
      {TOPICS.map(({ topic, label, icon }, index) => row(label, icon, !!off && !off.includes(topic), () => {
        if (off) change(off.includes(topic) ? off.filter(item => item !== topic) : [...off, topic]);
      }, index > 0))}
    </Fold>
  </ScrollView></StackedPage>;
});

const useStyles = themed(({ colors, cardSurface, workspace }) => StyleSheet.create({
  content: { paddingBottom: 32, gap: GAP, maxWidth: 800, width: '100%', alignSelf: 'center' },
  card: { ...cardSurface, paddingHorizontal: 18 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10 },
  divided: { borderTopWidth: 1, borderColor: workspace.divider },
  label: { flex: 1, fontSize: 15, fontWeight: '500' },
  bone: { width: 50, height: 30, borderRadius: 15 },
  note: { fontSize: 14, lineHeight: 22, color: colors.muted, paddingBottom: 14 },
  failed: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12, minHeight: 48, borderTopWidth: 1, borderColor: workspace.divider },
  failedText: { flexShrink: 1, fontSize: 14, lineHeight: 22, color: colors.danger },
  retry: { minHeight: 48, paddingHorizontal: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  retryText: { fontSize: 14, lineHeight: 22, fontWeight: '600', color: colors.action },
}));
