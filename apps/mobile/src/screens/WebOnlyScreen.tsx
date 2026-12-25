import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { webOnlyMessage } from '../lib/access';
import type { FaceStatus, Me } from '../lib/types';
import { BarsProvider, useHidingBars } from '../ui/Bars';
import { Pressable, Text } from '../ui/primitives';
import { TopBlur } from '../ui/TopBlur';
import { themed } from '../ui/theme';
import { AccountScreen } from './AccountScreen';
import { useT } from '../lib/preferences';

interface Props {
  me: Me;
  face: FaceStatus | null;
  // แอดมินที่มีรหัสนักศึกษายังลงทะเบียนใบหน้าได้
  onEnroll?: () => void;
  onSignOut: () => void;
}

// หน้าบัญชีแบบเดียวกับนักศึกษา แต่บอกให้ใช้เว็บ
export function WebOnlyScreen({ me, face, onEnroll, onSignOut }: Props) {
  const t = useT();
  const styles = useStyles();
  const { top } = useSafeAreaInsets();
  const bars = useHidingBars();
  const canEnroll = !!onEnroll && !!face && !face.complete;
  const banner = (me.role === 'student' || canEnroll) && <View style={styles.banner}>
    {me.role === 'student' && <Text style={styles.muted}>{t(webOnlyMessage(me))}</Text>}
    {canEnroll && <Pressable accessibilityRole="button" style={styles.action} onPress={onEnroll}>
      <Text style={styles.actionText}>{t("ลงทะเบียนใบหน้า")}</Text>
    </Pressable>}
  </View>;
  return <View style={styles.root}>
    <BarsProvider top={top} bottom={0} motion={bars} toTop={0}><AccountScreen me={me} face={face} banner={banner} onSignOut={onSignOut} /></BarsProvider>
    <TopBlur height={top} />
  </View>;
}

const useStyles = themed(({ colors }) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  banner: { gap: 8 },
  muted: { fontSize: 14, lineHeight: 23, color: colors.muted },
  action: { minHeight: 48, padding: 12, borderRadius: 12, backgroundColor: colors.actionFill, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 16, color: colors.ink, fontWeight: '500' },
}));
