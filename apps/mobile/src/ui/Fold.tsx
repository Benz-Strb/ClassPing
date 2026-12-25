import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SETTLE, useReducedMotion } from './motion';

interface Props {
  open: boolean;
  // ช่องไฟของกล่องที่ครอบอยู่ พับแล้วช่องไฟหายไปด้วย
  gap?: number;
  // เปิดอยู่ตั้งแต่แรก แต่ให้กางเข้ามา
  appear?: boolean;
  onClosed?: () => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

// รายละเอียดที่กางออกและพับเก็บในหน้า ของข้างล่างเลื่อนตามไปด้วยกัน
export function Fold({ open, gap = 0, appear = false, onClosed, style, children }: Props) {
  const still = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  // กางเสร็จแล้วปล่อยให้สูงตามเนื้อหา เช่นตอนพิมพ์แล้วมีข้อความเพิ่ม
  const [settled, setSettled] = useState(open && !appear);
  if (!open && settled) setSettled(false);
  const [tall, setTall] = useState(0);
  const [unfold] = useState(() => new Animated.Value(open && !appear ? 1 : 0));
  const closed = useRef(onClosed);
  useEffect(() => { closed.current = onClosed; });

  const ready = tall > 0;
  useEffect(() => {
    if (!mounted || open && !ready) return;
    // ความสูงให้ระบบขยับเองไม่ได้ ต้องคำนวณทีละเฟรม
    const animation = Animated.timing(unfold, { toValue: open ? 1 : 0, duration: still ? 0 : open ? 300 : 240, easing: SETTLE, useNativeDriver: false });
    animation.start(({ finished }) => {
      if (!finished) return;
      if (open) { setSettled(true); return; }
      setMounted(false);
      closed.current?.();
    });
    return () => animation.stop();
  }, [mounted, open, ready, still, unfold]);

  if (!mounted) return null;
  return <Animated.View pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'} style={{
    height: settled ? 'auto' : unfold.interpolate({ inputRange: [0, 1], outputRange: [0, tall] }),
    marginTop: unfold.interpolate({ inputRange: [0, 1], outputRange: [-gap, 0] }),
    opacity: unfold,
    overflow: settled ? 'visible' : 'hidden',
  }}>
    <View onLayout={({ nativeEvent: { layout } }) => setTall(layout.height)} style={[style, !settled && styles.folding]}>{children}</View>
  </Animated.View>;
}

const styles = StyleSheet.create({
  folding: { position: 'absolute', top: 0, left: 0, right: 0 },
});
