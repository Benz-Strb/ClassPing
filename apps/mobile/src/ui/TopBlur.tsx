import type { ComponentRef, ComponentType, ReactElement, RefObject } from 'react';
import { Platform, StyleSheet, View, type ViewProps, type ViewStyle } from 'react-native';
import MaskedView from '@react-native-masked-view/masked-view';
import { BlurTargetView, BlurView } from 'expo-blur';
import { useScheme } from '../lib/preferences';
import { useTheme } from './theme';
import { useUnder, type Under } from './under';

// type ของแพ็กเกจยังไม่ตรงกับ React Native รุ่นนี้
const Masked = MaskedView as unknown as ComponentType<ViewProps & { maskElement: ReactElement }>;

// หัวที่อยู่กับที่จางเลยขอบล่างไปนิดเดียว
const EDGE = 4;
// Android เบลอได้ตั้งแต่รุ่น 12 และต้องบอกว่าเบลอหน้าไหน ถ้าไม่ได้ใช้สีทึบขึ้นแทน นาฬิกากับแบตจะได้อ่านออก
const CAN_BLUR = Platform.OS !== 'android' || Platform.Version >= 31;

// เนื้อหาเลื่อนขึ้นไปใต้แถบเวลาของเครื่องได้ แล้วเบลอบางๆ ตรงนั้น จางหมดพอดีขอบล่างของแถบ
// solid ใช้หลังหัวที่มีชื่อหน้า ต้องทึบพอให้อ่านออก
export function TopBlur({ height, tint, solid, behind, under }: { height: number; tint?: string; solid?: boolean; behind?: RefObject<ComponentRef<typeof View> | null>; under?: Under }) {
  const { workspace } = useTheme();
  const dark = useScheme() === 'dark';
  // เบลอของ Android วาดใหม่ทั้งจอทุกเฟรม ส่วน iPhone เครื่องทำให้เอง
  const resting = !useUnder(under) && Platform.OS === 'android';
  if (!height) return null;
  const color = tint ?? workspace.band;
  const from = solid ? height - EDGE : height * 0.3;
  const to = solid ? height + EDGE : height;
  const mask = `linear-gradient(to bottom, #000000FF 0px, #000000FF ${from}px, #00000000 ${to}px)`;
  const blur = { intensity: solid ? 24 : 8, tint: dark ? 'dark' : 'light' } as const;
  const blurred = CAN_BLUR && (Platform.OS !== 'android' || !!behind);
  const shade = `${color}${blurred ? (solid ? 'CC' : '33') : solid ? 'F2' : 'B3'}`;
  return <View testID="top-blur" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.root, { height: to }]}>
    {Platform.OS !== 'web' && blurred && <Masked style={[styles.fill, resting && styles.resting]} maskElement={<View style={[styles.fill, { backgroundImage: mask }]} />}><BlurView {...blur} blurMethod="dimezisBlurViewSdk31Plus" blurReductionFactor={1.5} blurTarget={behind} style={styles.fill} /></Masked>}
    {Platform.OS === 'web' && <BlurView {...blur} style={[styles.fill, { maskImage: mask } as ViewStyle]} />}
    <View style={[StyleSheet.absoluteFill, { backgroundImage: `linear-gradient(to bottom, ${shade} 0px, ${shade} ${from}px, ${color}00 ${to}px)` }]} />
  </View>;
}

// หน้าที่จะถูกเบลออยู่ข้างหลัง TopBlur ต้องวางก่อน TopBlur เสมอ
export const Behind = Platform.OS === 'android' ? BlurTargetView : View;

const styles = StyleSheet.create({
  root: { position: 'absolute', top: 0, left: 0, right: 0 },
  fill: { flex: 1 },
  resting: { display: 'none' },
});
