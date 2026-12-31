import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useT } from '../lib/preferences';
import type { Push } from '../lib/use-push';
import { AppIcon } from './AppIcon';
import { Pressable, Text } from './primitives';
import { themed, useTheme } from './theme';

const KEY = 'classping-push-later';

// ถามในแอปก่อน กดเปิดแล้วค่อยให้เครื่องถาม ถ้าเครื่องถูกปฏิเสธแล้วจะถามใหม่ไม่ได้
export function PushCard({ push }: { push: Push }) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [later, setLater] = useState(true);
  useEffect(() => { AsyncStorage.getItem(KEY).then(saved => setLater(!!saved)).catch(() => {}); }, []);
  if (push.state !== 'ask' || later) return null;
  const close = () => { setLater(true); AsyncStorage.setItem(KEY, '1').catch(() => {}); };
  return <View style={styles.card}>
    <View style={styles.top}>
      <AppIcon name="bell" size={22} color={colors.action} />
      <Text style={styles.text}>{t('ให้มือถือแจ้งเมื่อเช็กชื่อแล้ว ใบลามีผล หรือคาบเรียนกับสอบเปลี่ยน')}</Text>
    </View>
    <View style={styles.buttons}>
      <Pressable style={styles.later} onPress={close}><Text style={styles.laterText}>{t('ไว้ทีหลัง')}</Text></Pressable>
      <Pressable style={styles.open} onPress={push.ask}><Text style={styles.openText}>{t('เปิดแจ้งเตือน')}</Text></Pressable>
    </View>
  </View>;
}

const useStyles = themed(({ colors, workspace }) => StyleSheet.create({
  card: { gap: 14, padding: 16, borderRadius: 16, backgroundColor: workspace.tint },
  top: { flexDirection: 'row', gap: 12 },
  text: { flex: 1, fontSize: 15, lineHeight: 24, color: colors.ink },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  later: { minHeight: 48, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  laterText: { fontSize: 15, fontWeight: '500', color: colors.action },
  open: { minHeight: 48, paddingHorizontal: 20, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill },
  openText: { fontSize: 15, fontWeight: '500', color: colors.onAction },
}));
