import { useContext, useState, type ReactNode } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { PullContext } from './pull';
import { themed } from './theme';

const FAR = 1000;
const FADE = 400;

// สีหัวหน้าจอ ยาวเต็มจอแล้วค่อยๆ จางลงเป็นพื้นหลัง ดึงหน้าลงแล้วหัวอยู่กับที่ มีแต่เนื้อหาที่เลื่อนลง
export function Band({ children }: { children?: ReactNode }) {
  const styles = useStyles();
  const pull = useContext(PullContext);
  const [stay] = useState(() => pull?.y.interpolate({ inputRange: [-1, 0], outputRange: [-1, 0], extrapolateLeft: 'extend', extrapolateRight: 'clamp' }));
  return <Animated.View onLayout={({ nativeEvent: { layout } }) => { if (layout.y) pull?.setHead(layout.y + layout.height); }} style={[styles.root, stay && { transform: [{ translateY: stay }] }]}>
    <View pointerEvents="none" style={styles.fill} />
    <View pointerEvents="none" style={styles.fade} />
    {children}
  </Animated.View>;
}

const useStyles = themed(({ workspace }) => StyleSheet.create({
  root: { gap: 8 },
  fill: { position: 'absolute', top: -FAR, bottom: '100%', left: -FAR, right: -FAR, backgroundColor: workspace.band },
  // ไล่สีด้วย style ถ้าใช้ SVG ใน Android จะเป็นรูปใหญ่กว่าจอทุกหน้า ตอนเลื่อนหน้าแล้วกระตุก
  fade: { position: 'absolute', top: 0, left: -FAR, right: -FAR, height: FADE, backgroundImage: `linear-gradient(to bottom, ${workspace.band}, ${workspace.background})` },
}));
