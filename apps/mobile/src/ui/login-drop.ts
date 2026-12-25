import { Animated, Easing } from 'react-native';
import { GLIDE } from './motion';

// ฉากหลังเข้าสู่ระบบ การ์ดพับลง โลโก้กลายเป็นหยดน้ำตกมาเด้งกลางจอ แล้วแผ่ออกเป็นหน้าแอป
export const createLoginDrop = () => ({
  fold: new Animated.Value(0),
  fall: new Animated.Value(0),
  hop: new Animated.Value(0),
  // บวกคือแบน ลบคือยืดยาว
  squash: new Animated.Value(0),
  splash: new Animated.Value(0),
  spread: new Animated.Value(0),
  wave: new Animated.Value(0),
  open: new Animated.Value(0),
});
export type LoginDrop = ReturnType<typeof createLoginDrop>;

const to = (value: Animated.Value, toValue: number, duration: number, easing: (value: number) => number) =>
  Animated.timing(value, { toValue, duration, easing, useNativeDriver: true });

const DOWN = Easing.in(Easing.quad);
const UP = Easing.out(Easing.quad);

export const playLoginDrop = (drop: LoginDrop) => Animated.sequence([
  Animated.parallel([
    to(drop.fold, 1, 320, GLIDE),
    Animated.sequence([
      Animated.delay(170),
      Animated.parallel([to(drop.fall, 1, 270, DOWN), to(drop.squash, -0.6, 220, UP)]),
    ]),
  ]),
  Animated.parallel([
    to(drop.splash, 1, 460, UP),
    Animated.sequence([
      to(drop.squash, 1, 70, UP),
      Animated.spring(drop.squash, { toValue: 0, stiffness: 320, damping: 11, mass: 1, restSpeedThreshold: 1, restDisplacementThreshold: 0.1, useNativeDriver: true }),
    ]),
    Animated.sequence([
      Animated.delay(60), to(drop.hop, 1, 170, UP), to(drop.hop, 0, 160, DOWN),
      Animated.parallel([
        to(drop.spread, 1, 680, GLIDE),
        Animated.sequence([Animated.delay(80), to(drop.wave, 1, 680, GLIDE)]),
        Animated.sequence([Animated.delay(160), to(drop.open, 1, 680, GLIDE)]),
      ]),
    ]),
  ]),
]);
