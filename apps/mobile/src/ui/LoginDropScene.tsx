import { Animated, Image, StyleSheet, View } from 'react-native';
import { classPingLogo } from './LoginClockIntro';
import type { LoginDrop } from './login-drop';
import { themes } from './theme';
import { useScreenSize } from './screen';

// หน้าเข้าสู่ระบบมีสีของตัวเอง ใช้เหมือนกันทั้งสองโหมด
const { colors, workspace } = themes.light;
const SIZE = 112;
const REST = 0.5;
const SPLASHES = [[-74, -30, 13], [-46, -62, 9], [-14, -48, 7], [22, -70, 11], [52, -44, 8], [80, -22, 12]] as const;

// logo คือตำแหน่งของโลโก้เหนือกระดาน tilt คือท่าเอนที่โลโก้ค้างอยู่
export function LoginDropScene({ drop, logo, tilt }: { drop: LoginDrop; logo: { x: number; y: number; size: number }; tilt: ({ translateY: Animated.AnimatedInterpolation<number> } | { rotate: Animated.AnimatedInterpolation<string> })[] }) {
  const { width, height } = useScreenSize();
  const from = { x: logo.x + logo.size / 2, y: logo.y + logo.size / 2 };
  const full = Math.hypot(width, height) / SIZE * 1.08;
  const middle = { left: width / 2 - SIZE / 2, top: height / 2 - SIZE / 2 };
  const shrink = drop.fold.interpolate({ inputRange: [0, 1], outputRange: [1, REST] });
  const grow = drop.spread.interpolate({ inputRange: [0, 0.03, 1], outputRange: [1, 0.9, full / REST] });
  const size = Animated.multiply(shrink, grow);
  const travel = [
    { translateX: drop.fall.interpolate({ inputRange: [0, 1], outputRange: [from.x - width / 2, 0] }) },
    { translateY: Animated.add(drop.fall.interpolate({ inputRange: [0, 1], outputRange: [from.y - height / 2, 0] }), drop.hop.interpolate({ inputRange: [0, 1], outputRange: [0, -38] })) },
  ];
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
    {SPLASHES.map(([x, y, dot]) => <Animated.View key={x} style={[styles.dot, {
      width: dot, height: dot, left: width / 2 - dot / 2, top: height / 2 + SIZE * REST / 2 - dot,
      opacity: drop.splash.interpolate({ inputRange: [0, 0.01, 0.7, 1], outputRange: [0, 1, 1, 0] }),
      transform: [
        { translateX: drop.splash.interpolate({ inputRange: [0, 1], outputRange: [0, x] }) },
        { translateY: drop.splash.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, y, y * 0.45] }) },
        { scale: drop.splash.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.6, 1, 0.4] }) },
      ],
    }]} />)}
    <Animated.View style={[styles.place, middle, { transform: travel }]}>
      <Animated.View style={[styles.circle, {
        opacity: drop.fold.interpolate({ inputRange: [0, 0.35, 0.7, 1], outputRange: [0, 0, 1, 1] }),
        transform: [
          { scaleX: Animated.multiply(size, drop.squash.interpolate({ inputRange: [-1, 1], outputRange: [0.66, 1.34] })) },
          { scaleY: Animated.multiply(size, drop.squash.interpolate({ inputRange: [-1, 1], outputRange: [1.34, 0.66] })) },
        ],
      }]} />
      <Animated.View style={[styles.emblem, { opacity: drop.fold.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 0, 0] }), transform: [...tilt, { scale: shrink }] }]}>
        <Image source={classPingLogo} style={{ width: logo.size, height: logo.size }} accessible={false} />
      </Animated.View>
    </Animated.View>
    <Animated.View style={[styles.circle, styles.pale, middle, {
      opacity: drop.wave.interpolate({ inputRange: [0, 0.01, 1], outputRange: [0, 1, 1] }),
      transform: [{ scale: drop.wave.interpolate({ inputRange: [0, 1], outputRange: [0.1, full] }) }],
    }]} />
  </View>;
}

const styles = StyleSheet.create({
  place: { position: 'absolute', width: SIZE, height: SIZE },
  circle: { position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: colors.actionFill },
  pale: { backgroundColor: workspace.band },
  dot: { position: 'absolute', borderRadius: 999, backgroundColor: colors.actionFill },
  emblem: { position: 'absolute', width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
});
