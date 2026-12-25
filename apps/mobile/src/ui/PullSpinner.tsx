import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { HOLD, PULL_ROOM, TRIGGER } from '../lib/pull-room';

const SIZE = 28;
const PETALS = Array.from({ length: 8 }, (_, index) => index);
const FIRST = 20;
const STEP = (TRIGGER - FIRST) / PETALS.length;
// หมุนเป็นจังหวะทีละกลีบ
const tick = (time: number) => Math.floor(time * PETALS.length) / PETALS.length;

// วงโหลดแบบ iPhone สำหรับ Android ดึงลงแล้วขึ้นทีละกลีบ ครบเมื่อปล่อยแล้วรีเฟรช โหลดเสร็จค่อยหดหาย
export function PullSpinner({ y, refreshing, color }: { y: Animated.Value; refreshing: boolean; color: string }) {
  const [spun, setSpun] = useState(refreshing);
  if (refreshing && !spun) setSpun(true);
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!spun) return;
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 900, easing: tick, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [spun, turn]);
  const [parts] = useState(() => ({
    leave: y.interpolate({ inputRange: [PULL_ROOM - HOLD, PULL_ROOM - 8], outputRange: [1, 0], extrapolate: 'clamp' }),
    rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }),
    petals: PETALS.map(index => y.interpolate({
      inputRange: [PULL_ROOM - FIRST - STEP * (index + 1), PULL_ROOM - FIRST - STEP * index], outputRange: [1, 0], extrapolate: 'clamp',
    })),
  }));
  // ค่าความเข้มที่ฝั่งเครื่องขยับไว้จะค้างอยู่ ตอนเริ่มหมุนจึงต้องวาดชุดใหม่
  return <Animated.View key={spun ? 'spin' : 'pull'} style={[styles.wheel, spun && { opacity: parts.leave, transform: [{ scale: parts.leave }, { rotate: parts.rotate }] }]}>
    {PETALS.map(index => <Animated.View key={index} style={[styles.arm, { transform: [{ rotate: `${index * 45}deg` }], opacity: spun ? 0.2 + 0.8 * index / 7 : parts.petals[index] }]}>
      <View style={[styles.petal, { backgroundColor: color }]} />
    </Animated.View>)}
  </Animated.View>;
}

const styles = StyleSheet.create({
  wheel: { width: SIZE, height: SIZE, alignSelf: 'center' },
  arm: { ...StyleSheet.absoluteFill, alignItems: 'center' },
  petal: { width: 3.5, height: 8.5, borderRadius: 2 },
});
