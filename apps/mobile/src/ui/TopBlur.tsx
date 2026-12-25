import type { ComponentType, ReactElement } from 'react';
import { Platform, StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native';
import MaskedView from '@react-native-masked-view/masked-view';
import { BlurView } from 'expo-blur';
import { useScheme } from '../lib/preferences';
import { useTheme } from './theme';

// type ของแพ็กเกจยังไม่ตรงกับ React Native รุ่นนี้
const Masked = MaskedView as unknown as ComponentType<ViewProps & { maskElement: ReactElement }>;

// หัวที่อยู่กับที่จางเลยขอบล่างไปนิดเดียว
const EDGE = 4;
// Android ยังไม่เบลอ ใช้สีทึบขึ้นแทน นาฬิกากับแบตจะได้อ่านออก
const THIN = Platform.OS === 'android' ? 'B3' : '33';
const SOLID = Platform.OS === 'android' ? 'F2' : 'CC';

// เนื้อหาเลื่อนขึ้นไปใต้แถบเวลาของเครื่องได้ แล้วเบลอบางๆ ตรงนั้น จางหมดพอดีขอบล่างของแถบ
// solid ใช้หลังหัวที่มีชื่อหน้า ต้องทึบพอให้อ่านออก
export function TopBlur({ height, tint, solid }: { height: number; tint?: string; solid?: boolean }) {
  const { workspace } = useTheme();
  const dark = useScheme() === 'dark';
  if (!height) return null;
  const color = tint ?? workspace.band;
  const from = solid ? height - EDGE : height * 0.3;
  const to = solid ? height + EDGE : height;
  const mask = `linear-gradient(to bottom, #000000FF 0px, #000000FF ${from}px, #00000000 ${to}px)`;
  const blur = { intensity: solid ? 24 : 8, tint: dark ? 'dark' : 'light' } as const;
  const shade = `${color}${solid ? SOLID : THIN}`;
  return <View testID="top-blur" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.root, { height: to }]}>
    {Platform.OS === 'ios' && <Masked style={styles.fill} maskElement={<View style={[styles.fill, { backgroundImage: mask }]} />}><BlurView {...blur} style={styles.fill} /></Masked>}
    {Platform.OS === 'web' && <BlurView {...blur} style={[styles.fill, { maskImage: mask } as ViewStyle]} />}
    <View style={[StyleSheet.absoluteFill, { backgroundImage: `linear-gradient(to bottom, ${shade} 0px, ${shade} ${from}px, ${color}00 ${to}px)` }]} />
  </View>;
}

const styles = StyleSheet.create({
  root: { position: 'absolute', top: 0, left: 0, right: 0 },
  fill: { flex: 1 },
});
