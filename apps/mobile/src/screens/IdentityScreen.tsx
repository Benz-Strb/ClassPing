import { EnrollmentStep } from '../ui/EnrollmentStep';
import { AppIcon } from '../ui/AppIcon';
import { themed, useTheme } from '../ui/theme';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Pressable, Text } from '../ui/primitives';
import * as ImagePicker from 'expo-image-picker';
import { discardCached, prepareCard, takenOn, type CardImage } from '../lib/face';
import { useT } from '../lib/preferences';

const STEPS = [
  'เปิดบัตรนักศึกษาออนไลน์ในแอปของมหาวิทยาลัย',
  'จับภาพหน้าจอให้เห็นตั้งแต่รหัสจนถึงวันออกบัตรด้านล่าง ใช้บัตรภาษาไทยหรืออังกฤษก็ได้',
  'กดเลือกภาพด้านล่าง แล้วสแกนหน้าต่อ',
];

interface Props {
  // ข้อความจากรอบก่อน เช่น บัตรไม่ใช่ของวันนี้
  error: string | null;
  onPicked: (card: CardImage) => void;
  onSignOut: () => void;
}

// ภาพบัตรใช้ยืนยันว่าเป็นเจ้าของบัญชี ส่งไปตรวจแล้วไม่ถูกเก็บ
export function IdentityScreen({ error, onPicked, onSignOut }: Props) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function pick() {
    setBusy(true);
    setProblem(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: true });
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      // สำเนาที่ตัวเลือกรูปคัดลอกมาไม่ใช้แล้ว เปิดไม่ได้ก็ต้องลบ
      const uri = await prepareCard(asset).finally(() => discardCached(asset.uri));
      onPicked({ uri, takenOn: takenOn(asset) });
    } catch {
      setProblem('เปิดภาพไม่สำเร็จ ลองเลือกใหม่อีกครั้ง');
    } finally {
      setBusy(false);
    }
  }

  return (
    <EnrollmentStep current={1} from={error ? -1 : 1} icon="card" title={t("ยืนยันบัตรนักศึกษา")} footer={<>
      {(problem ?? error) && <Text accessibilityRole="alert" style={styles.error}>{t(problem ?? error ?? '')}</Text>}
      <Pressable style={styles.primary} onPress={pick} disabled={busy} accessibilityState={{ busy, disabled: busy }}>
        {busy ? <ActivityIndicator color={colors.onAction} /> : <View style={styles.buttonContent}><AppIcon name="image" color={colors.onAction} size={22} /><Text style={styles.primaryText}>{t("เลือกภาพบัตรนักศึกษา")}</Text></View>}
      </Pressable>
      <Pressable style={styles.link} onPress={onSignOut}>
        <Text style={styles.linkText}>{t("ออกจากระบบ")}</Text>
      </Pressable>
    </>}>
      <Text style={styles.body}>{t("ใช้ภาพบัตรของวันนี้ ระบบจะเทียบรหัสกับบัญชี และเทียบหน้าในบัตรกับหน้าคุณ")}</Text>
      <View style={styles.instructions}>{STEPS.map((step, i) => (
        <View key={step} style={styles.step}><View style={styles.stepNumber}><Text style={styles.stepNumberText}>{i + 1}</Text></View><Text style={styles.stepText}>{t(step)}</Text></View>
      ))}</View>
    </EnrollmentStep>
  );
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  instructions: { gap: 20, padding: 20, borderRadius: 16, backgroundColor: colors.surface },
  step: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  stepNumber: { width: 28, height: 28, borderRadius: 10, backgroundColor: colors.selected, alignItems: 'center', justifyContent: 'center' },
  stepNumberText: { fontSize: 14, fontWeight: '500', color: colors.action },
  stepText: { flex: 1, fontSize: 15, lineHeight: 25, color: colors.ink },
  buttonContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  body: { fontSize: 15, lineHeight: 24, color: colors.muted },
  error: { color: colors.danger, fontSize: 15, padding: 14, borderRadius: 12, backgroundColor: colors.dangerBg },
  primary: { minHeight: 52, justifyContent: 'center', backgroundColor: colors.fill, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  primaryText: { color: colors.onAction, fontSize: 16 },
  link: { minHeight: 54, justifyContent: 'center', alignItems: 'center', padding: 8 },
  linkText: { color: colors.muted },
}));
