import { Children, cloneElement, isValidElement, forwardRef, createContext, useContext, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Text as NativeText, TextInput as NativeTextInput, ScrollView as NativeScrollView, Pressable as NativePressable,
  ActivityIndicator, Animated, StyleSheet, useWindowDimensions, type ActivityIndicatorProps, type TextProps, type TextInputProps, type ScrollViewProps, type PressableProps,
} from 'react-native';
import { isLoaded } from 'expo-font';
import { MOTION, SETTLE, useReducedMotion } from './motion';
import { layout, themed, useTheme } from './theme';

const InactiveControl = createContext(false);

// ฟอนต์ของแอปไม่มีตัวจีน ใช้ฟอนต์ของเครื่องแทนน้ำหนักจะได้ถูก
const CHINESE = /[\u3000-\u303F\u4E00-\u9FFF\uFF00-\uFFEF]/;

function fontStyle(style: TextProps['style'], latin = false) {
  const flat = StyleSheet.flatten(style);
  const weight = flat?.fontWeight;
  const face = weight === 'bold' || Number(weight) >= 700 ? 'Bold' : Number(weight) >= 600 ? 'SemiBold' : Number(weight) >= 500 ? 'Medium' : 'Regular';
  const family = `${latin ? 'Geist' : 'Kanit'}-${face}`;
  return isLoaded(family) ? { fontFamily: family, fontWeight: 'normal' as const } : {};
}

export function Text({ style, children, ...props }: TextProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const inactive = useContext(InactiveControl);
  const content = [children].flat().filter(part => typeof part === 'string' || typeof part === 'number').join('');
  const latin = (typeof children === 'string' || typeof children === 'number') && !/[\u0E00-\u0E7F]/.test(content);
  const flat = StyleSheet.flatten(style);
  const lineHeight = flat?.lineHeight ?? Math.ceil((flat?.fontSize ?? 16) * 1.5);
  return <NativeText {...props} style={[styles.text, { lineHeight }, style, inactive && {color: colors.muted}, CHINESE.test(content) ? null : fontStyle(style, latin)]}>{children}</NativeText>;
}

const AnimatedPressable = Animated.createAnimatedComponent(NativePressable);

// กดแล้วยุบลงเล็กน้อย ใส่ still เมื่อปุ่มนั้นมี motion ของตัวเองหรือเป็นแถวเต็มความกว้าง
export const Pressable = forwardRef<ComponentRef<typeof NativePressable>, PressableProps & { still?: boolean }>(function Pressable({ style, children, disabled, accessibilityState, still, onPressIn, onPressOut, ...props }, ref) {
  const styles = useStyles();
  const { colors } = useTheme();
  const inactive = disabled || accessibilityState?.disabled;
  const reduced = useReducedMotion();
  const [held, setHeld] = useState(false);
  const pressed = held && !inactive;
  const [scale] = useState(() => new Animated.Value(1));
  const shrunk = pressed && !still && !reduced;
  const wasShrunk = useRef(false);
  useEffect(() => {
    if (wasShrunk.current === shrunk) return;
    wasShrunk.current = shrunk;
    const animation = Animated.timing(scale, { toValue: shrunk ? 0.97 : 1, duration: shrunk ? MOTION.press : MOTION.release, easing: SETTLE, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [scale, shrunk]);
  const state = { pressed, hovered: false };
  return <AnimatedPressable ref={ref} accessibilityRole="button" {...props} disabled={inactive} accessibilityState={accessibilityState} onPressIn={event => { setHeld(true); onPressIn?.(event); }} onPressOut={event => { setHeld(false); onPressOut?.(event); }}
    style={[styles.target, typeof style === 'function' ? style(state) : style, pressed && styles.pressed, inactive && styles.disabled, !still && { transform: [{ scale }] }]}>
    <InactiveControl.Provider value={!!inactive}>{Children.map(typeof children === 'function' ? children(state) : children, child => {
      if (!inactive) return child;
      if (isValidElement<ActivityIndicatorProps>(child) && child.type === ActivityIndicator) return cloneElement(child, { color: colors.muted });
      return child;
    })}</InactiveControl.Provider>
  </AnimatedPressable>;
});

export const TextInput = forwardRef<ComponentRef<typeof NativeTextInput>, TextInputProps>(function TextInput({ style, onFocus, onBlur, placeholderTextColor, ...props }, ref) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return <NativeTextInput ref={ref}
    onFocus={event => { setFocused(true); onFocus?.(event); }}
    onBlur={event => { setFocused(false); onBlur?.(event); }} {...props} placeholderTextColor={placeholderTextColor ?? colors.muted} selectionColor={colors.action} style={[styles.input, style, focused && styles.focused, fontStyle(style)]} />;
});

export const ScrollView = forwardRef<ComponentRef<typeof NativeScrollView>, ScrollViewProps>(function ScrollView({ contentContainerStyle, style, horizontal, ...props }, ref) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const gutter = width < layout.compact ? 14 : width < layout.tablet ? 18 : 32;
  return <NativeScrollView ref={ref} keyboardShouldPersistTaps="handled" {...props} horizontal={horizontal} style={[styles.scroll, style]} contentContainerStyle={horizontal ? contentContainerStyle : [styles.content, contentContainerStyle, { paddingHorizontal: gutter }]} />;
});

const useStyles = themed(({ colors }) => StyleSheet.create({
  focused: { borderColor: colors.action, boxShadow: `0 0 0 3px ${colors.focus}` },
  pressed: { opacity: 0.8 },
  target: { minHeight: layout.target, minWidth: 0 },
  disabled: { opacity: 1, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.outline },
  text: { color: colors.ink, fontSize: 16, lineHeight: 25, flexShrink: 1 },
  input: { minHeight: layout.target, color: colors.ink, backgroundColor: colors.surface, borderRadius: 12, fontSize: 16, lineHeight: 24, paddingHorizontal: 12 },
  scroll: { minWidth: 0 },
  content: { flexGrow: 1, width: '100%', maxWidth: layout.content, alignSelf: 'center' },
}));
