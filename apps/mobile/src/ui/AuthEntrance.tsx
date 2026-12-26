import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import { LoginScreen } from '../screens/LoginScreen';
import { createLoginDrop, playLoginDrop } from './login-drop';
import { themes } from './theme';
import { useScreenSize } from './screen';

// หน้าเข้าสู่ระบบมีสีของตัวเอง ใช้เหมือนกันทั้งสองโหมด
const { colors } = themes.light;

interface Props {
  children: (onReady: (success: boolean) => void) => ReactNode;
}

export function AuthEntrance({ children }: Props) {
  const [ready, setReady] = useState<boolean | null>(null);
  const [finished, setFinished] = useState(false);
  const [reduced, setReduced] = useState<boolean | null>(null);
  const { width, height } = useScreenSize();
  const [drop] = useState(createLoginDrop);
  const [reveal] = useState(() => new Animated.Value(0));
  // วงกลมที่ขยาย ข้างในขยายกลับเท่ากัน หน้าแอปจึงอยู่นิ่งและเห็นมากขึ้นเรื่อยๆ
  const [circle] = useState(() => {
    const scale = drop.open.interpolate({ inputRange: [0, 1], outputRange: [0.02, 1] });
    return { clip: [{ scale }], still: [{ scale: Animated.divide(1, scale) }] };
  });
  const onReady = useCallback((success: boolean) => setReady(current => current ?? success), []);

  useEffect(() => {
    let active = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduced(value); }).catch(() => { if (active) setReduced(true); });
    return () => { active = false; subscription.remove(); };
  }, []);

  const gentle = reduced !== false || !ready;
  useEffect(() => {
    if (ready === null || reduced === null || finished) return;
    if (gentle) drop.open.setValue(1);
    const animation = gentle ? Animated.timing(reveal, { toValue: 1, duration: 160, useNativeDriver: true }) : playLoginDrop(drop);
    animation.start(({ finished: completed }) => { if (completed) setFinished(true); });
    return () => animation.stop();
  }, [drop, finished, gentle, ready, reduced, reveal]);

  const across = Math.ceil(Math.hypot(width, height)) + 2;
  const left = (width - across) / 2;
  const top = (height - across) / 2;
  const opacity = finished ? 1 : gentle ? reveal : drop.open.interpolate({ inputRange: [0, 0.01, 1], outputRange: [0, 1, 1] });

  return (
    <View style={styles.root}>
      {!finished && <View style={styles.overlay} accessibilityViewIsModal pointerEvents="none">
        <LoginScreen error={null} drop={drop} preparing={ready === null} />
      </View>}
      <Animated.View style={[finished ? styles.overlay : [styles.clip, { left, top, width: across, height: across, borderRadius: across / 2 }], { opacity, transform: circle.clip }]} accessibilityElementsHidden={!finished} importantForAccessibility={finished ? 'auto' : 'no-hide-descendants'} pointerEvents={finished ? 'auto' : 'none'}>
        <Animated.View style={[finished ? styles.root : { position: 'absolute', left: -left, top: -top, width, height }, { transform: circle.still }]}>
          {children(onReady)}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  clip: { position: 'absolute', overflow: 'hidden' },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.background },
});
