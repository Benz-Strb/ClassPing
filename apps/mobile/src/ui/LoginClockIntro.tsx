import { useEffect, useState } from 'react';
import { Animated, Easing, Image, StyleSheet } from 'react-native';
import { themes } from './theme';
import { useScreenSize } from './screen';

// หน้าเข้าสู่ระบบมีสีของตัวเอง ใช้เหมือนกันทั้งสองโหมด
const { colors } = themes.light;

export const CLOCK_MS = 1850;
// รูปไม่มาสักทีก็ไม่บังหน้าเข้าสู่ระบบไว้นานกว่านี้
const GIVE_UP = 1500;
export const clockFace = require('../../assets/classping-clock-face.png');
export const classPingLogo = require('../../assets/classping-logo.png');
export const clockSize = (width: number) => Math.max(135, Math.min(width * 0.4, 220));

// บังหน้าเข้าสู่ระบบตั้งแต่เฟรมแรก ไม่อย่างนั้นหน้านั้นแวบขึ้นมาก่อนนาฬิกา reduced เป็น null คือยังไม่รู้ค่าของเครื่อง
export function LoginClockIntro({ hidden, reduced }: { hidden: boolean; reduced: boolean | null }) {
  const { width, height } = useScreenSize();
  const size = clockSize(width);
  const [progress] = useState(() => new Animated.Value(0));
  const [loaded, setLoaded] = useState(false);
  const [finished, setFinished] = useState(false);
  const started = loaded && reduced === false;

  useEffect(() => {
    if (!started) {
      const timer = setTimeout(() => setFinished(true), GIVE_UP);
      return () => clearTimeout(timer);
    }
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: CLOCK_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    animation.start(({ finished: completed }) => {
      if (completed) setFinished(true);
    });
    return () => animation.stop();
  }, [progress, started]);

  if (finished || reduced) return null;

  const pivot = size * 0.5245;
  const handWidth = size * 0.032;
  const hubSize = size * 0.07;
  const spinTime = [0, 0.06, 0.15, 0.25, 0.35, 0.45, 0.55, 1];
  const spin = [0, 0, 0.17, 0.52, 0.79, 0.94, 1, 1];
  const shakeTime = [0, 0.56, 0.60, 0.64, 0.68, 0.72, 0.77, 1];
  const shake = [0, 0, -5, 5, -3, 2, 0, 0];

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.overlay, {
        opacity: hidden ? 0 : progress.interpolate({ inputRange: [0, 0.83, 1], outputRange: [1, 1, 0] }),
      }]}
    >
      <Animated.View style={{
        width: size,
        height: size,
        opacity: loaded ? 1 : 0,
        transform: [
          { translateX: progress.interpolate({ inputRange: shakeTime, outputRange: shake }) },
          { rotate: progress.interpolate({ inputRange: shakeTime, outputRange: shake.map(value => `${value}deg`) }) },
          { scale: progress.interpolate({
            inputRange: [0, 0.77, 0.85, 0.93, 1],
            outputRange: [1, 1, 1.45, 3.2, Math.max(6, Math.hypot(width, height) / size)],
          }) },
        ],
      }}>
        <Image source={clockFace} style={styles.image} fadeDuration={0} onLoad={() => setLoaded(true)} onError={() => setFinished(true)} />
        {[{ length: 0.19, start: -60, stop: 360 }, { length: 0.26, start: 65, stop: 720 }].map(hand => {
          const length = size * hand.length;
          return (
            <Animated.View key={hand.start} style={[styles.hand, {
              left: (size - handWidth) / 2,
              top: pivot - length,
              width: handWidth,
              height: length,
              transformOrigin: 'center bottom',
              transform: [{ rotate: progress.interpolate({
                inputRange: spinTime,
                outputRange: spin.map(value => `${hand.start + (hand.stop - hand.start) * value}deg`),
              }) }],
            }]} />
          );
        })}
        <Animated.View style={[styles.hand, {
          left: (size - hubSize) / 2, top: pivot - hubSize / 2, width: hubSize, height: hubSize,
        }]} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.selected },
  image: { width: '100%', height: '100%' },
  hand: { position: 'absolute', borderRadius: 999, backgroundColor: colors.ink },
});
