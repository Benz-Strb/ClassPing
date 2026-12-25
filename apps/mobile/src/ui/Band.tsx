import { useContext, useId, useState, type ReactNode } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { PullContext } from './pull';
import { themed, useTheme } from './theme';

const FAR = 1000;
const FADE = 400;

// สีหัวหน้าจอ ยาวเต็มจอแล้วค่อยๆ จางลงเป็นพื้นหลัง ดึงหน้าลงแล้วหัวอยู่กับที่ มีแต่เนื้อหาที่เลื่อนลง
export function Band({ children }: { children?: ReactNode }) {
  const styles = useStyles();
  const { workspace } = useTheme();
  // หลายหน้าเปิดค้างพร้อมกัน ชื่อสีต้องไม่ซ้ำ
  const id = `band${useId().replace(/\W/g, '')}`;
  const pull = useContext(PullContext);
  const [stay] = useState(() => pull?.y.interpolate({ inputRange: [-1, 0], outputRange: [-1, 0], extrapolateLeft: 'extend', extrapolateRight: 'clamp' }));
  return <Animated.View onLayout={({ nativeEvent: { layout } }) => { if (layout.y) pull?.setHead(layout.y + layout.height); }} style={[styles.root, stay && { transform: [{ translateY: stay }] }]}>
    <View pointerEvents="none" style={styles.fill} />
    <View pointerEvents="none" style={styles.fade}><Svg width="100%" height={FADE}>
      <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={workspace.band} /><Stop offset="1" stopColor={workspace.background} /></LinearGradient></Defs>
      <Rect width="100%" height={FADE} fill={`url(#${id})`} />
    </Svg></View>
    {children}
  </Animated.View>;
}

const useStyles = themed(({ workspace }) => StyleSheet.create({
  root: { gap: 8 },
  fill: { position: 'absolute', top: -FAR, bottom: '100%', left: -FAR, right: -FAR, backgroundColor: workspace.band },
  fade: { position: 'absolute', top: 0, left: -FAR, right: -FAR, height: FADE },
}));
