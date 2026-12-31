import { Animated } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

// เงาขอบซ้ายของหน้าที่เลื่อนตามนิ้ว ปกติอยู่นอกจอ
const EDGE_SHADE = 18;
export function PageEdge({ drag }: { drag: Animated.Value }) {
  return <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: -EDGE_SHADE, width: EDGE_SHADE, transform: [{ translateX: drag }] }}>
    <Svg width={EDGE_SHADE} height="100%">
      <Defs><LinearGradient id="pageEdge" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#08101c" stopOpacity={0} /><Stop offset="1" stopColor="#08101c" stopOpacity={0.16} /></LinearGradient></Defs>
      <Rect width="100%" height="100%" fill="url(#pageEdge)" />
    </Svg>
  </Animated.View>;
}
