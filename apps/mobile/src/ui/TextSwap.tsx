import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

interface Props {
  // เปลี่ยนเมื่อไร ข้อความเดิมเลื่อนออก ข้อความใหม่เลื่อนเข้าแทน
  id: string;
  // บรรทัดถัดไปเริ่มช้ากว่าบรรทัดก่อนเล็กน้อย
  order?: number;
  reduced: boolean;
  children: ReactNode;
}

const swapOf = (id: string, children: ReactNode, leaving: ReactNode, turn: number) => ({
  id, children, leaving, turn, exit: new Animated.Value(0), enter: new Animated.Value(leaving ? 0 : 1),
});

export function TextSwap({ id, order = 0, reduced, children }: Props) {
  const [shown, setShown] = useState(() => swapOf(id, children, null, 0));
  if (shown.id !== id) setShown(swapOf(id, children, reduced ? null : shown.children, shown.turn + 1));
  const { leaving, exit, enter, turn } = shown;

  useEffect(() => {
    if (!leaving) return;
    // ข้อความเดิมหายหมดก่อน ข้อความใหม่จึงเข้า ไม่ให้สองภาษาซ้อนกัน
    const animation = Animated.sequence([
      Animated.timing(exit, { toValue: 1, duration: 200, delay: order * 70, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(enter, { toValue: 1, duration: 400, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    animation.start(({ finished }) => {
      if (finished) setShown(current => current.turn === turn ? { ...current, leaving: null } : current);
    });
    return () => animation.stop();
  }, [leaving, exit, enter, turn, order]);

  // key ใหม่ทุกครั้งที่เปลี่ยน ไม่อย่างนั้นมือถือจะยังใช้ค่าความชัดของรอบก่อนจนกว่าจะเริ่มขยับ
  return <View>
    <Animated.View key={`in-${turn}`} style={{
      opacity: enter,
      transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
    }}>{children}</Animated.View>
    {leaving && <Animated.View key={`out-${turn}`} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={[styles.leaving, {
      opacity: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
      transform: [{ translateY: exit.interpolate({ inputRange: [0, 1], outputRange: [0, -12] }) }],
    }]}>{leaving}</Animated.View>}
  </View>;
}

const styles = StyleSheet.create({
  leaving: { position: 'absolute', top: 0, left: 0, right: 0 },
});
