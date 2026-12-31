import { useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { clockFace } from './LoginClockIntro';
import { themes } from './theme';

const { colors } = themes.light;
const RING_MS = 1800;
const PIVOT = 0.5245;

// โลโก้เป็นนาฬิกาแขวนเหนือกระดาน แตะแล้วเข็มวิ่งครบรอบ นาฬิกาสั่น มีวงคลื่นออกไป
export function LoginLogo({ size, reduced, style }: { size: number; reduced: boolean; style?: StyleProp<ViewStyle> | Animated.WithAnimatedValue<StyleProp<ViewStyle>> }) {
  const [ring] = useState(() => new Animated.Value(0));
  const ringing = useRef(false);
  function play() {
    if (reduced || ringing.current) return;
    ringing.current = true;
    ring.setValue(0);
    Animated.timing(ring, { toValue: 1, duration: RING_MS, easing: Easing.linear, useNativeDriver: true }).start(() => { ringing.current = false; });
  }
  const hand = size * 0.26, thick = size * 0.032, hub = size * 0.07, pivot = size * PIVOT;
  const spin = ring.interpolate({ inputRange: [0, 0.08, 0.18, 0.28, 0.38, 0.46, 1], outputRange: ['0deg', '20deg', '130deg', '270deg', '345deg', '360deg', '360deg'] });
  const shake = ring.interpolate({ inputRange: [0, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 1], outputRange: ['0deg', '0deg', '-8deg', '8deg', '-6deg', '5deg', '-3deg', '0deg', '0deg'] });
  return <Animated.View style={[{ width: size, height: size }, style]}>
    <Pressable accessibilityRole="header" accessibilityLabel="ClassPing" onPress={play} style={StyleSheet.absoluteFill}>
      {[0.42, 0.53].map(from => <Animated.View key={from} style={[styles.wave, {
        opacity: ring.interpolate({ inputRange: [0, from, from + 0.01, from + 0.46, 1], outputRange: [0, 0, 0.75, 0, 0] }),
        transform: [{ scale: ring.interpolate({ inputRange: [0, from, from + 0.46, 1], outputRange: [0.94, 0.94, 1.5, 1.5] }) }],
      }]} />)}
      <Animated.View style={{ width: size, height: size, transform: [{ rotate: shake }] }}>
        <Image source={clockFace} style={{ width: size, height: size }} accessible={false} />
        <Animated.View style={[styles.ink, { left: (size - thick) / 2, top: pivot - hand, width: thick, height: hand, transformOrigin: 'center bottom', transform: [{ rotate: spin }] }]} />
        <Animated.View style={[styles.ink, { left: (size - hub) / 2, top: pivot - hub / 2, width: hub, height: hub }]} />
      </Animated.View>
    </Pressable>
  </Animated.View>;
}

const styles = StyleSheet.create({
  wave: { ...StyleSheet.absoluteFill, borderWidth: 3, borderColor: '#5B95CC', borderRadius: 999 },
  ink: { position: 'absolute', borderRadius: 999, backgroundColor: colors.ink },
});
