import { Children, cloneElement, isValidElement, forwardRef, createContext, useCallback, useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Text as NativeText, TextInput as NativeTextInput, ScrollView as NativeScrollView, Pressable as NativePressable,
  ActivityIndicator, Animated, Dimensions, Platform, StyleSheet, useWindowDimensions, type ActivityIndicatorProps, type TextProps, type TextInputProps, type ScrollViewProps, type PressableProps, type NativeScrollEvent, type LayoutChangeEvent, type NativeSyntheticEvent, type RefreshControlProps,
} from 'react-native';
import { isLoaded } from 'expo-font';
import { TOP, trackScroll, type BarScroll } from '../lib/scroll-hide';
import { BACK_ROW, useBars } from './Bars';
import { MOTION, prefersStill, SETTLE, useReducedMotion, useShown } from './motion';
import { PullContext, usePullRoom } from './pull';
import { PullSpinner } from './PullSpinner';
import { layout, pageGutter, themed, useTheme } from './theme';
import { TypingContext, useReveal, useTyping } from './typing';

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
// ใส่ bare เมื่อปุ่มไม่มีกรอบของตัวเอง ปิดใช้แล้วจะได้ไม่มีกรอบโผล่มา
// onPress ที่คืน promise จะกดซ้ำไม่ได้จนกว่างานเดิมจะเสร็จ กันแตะรัวแล้วส่งซ้ำก่อนปุ่มทันปิด
export const Pressable = forwardRef<ComponentRef<typeof NativePressable>, PressableProps & { still?: boolean; bare?: boolean }>(function Pressable({ style, children, disabled, accessibilityState, still, bare, onPress, onPressIn, onPressOut, ...props }, ref) {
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
  const running = useRef<unknown>(null);
  // หน้าจอปิดปุ่มเองแล้ว เปิดกลับมาเมื่อไรก็กดได้เลย
  useEffect(() => { if (inactive) running.current = null; }, [inactive]);
  const press: PressableProps['onPress'] = event => {
    if (running.current) return;
    const job: unknown = onPress?.(event);
    if (!(job instanceof Promise)) return;
    running.current = job;
    void job.finally(() => { if (running.current === job) running.current = null; });
  };
  const state = { pressed, hovered: false };
  return <AnimatedPressable ref={ref} accessibilityRole="button" {...props} disabled={inactive} accessibilityState={accessibilityState} onPress={onPress && press} onPressIn={event => { setHeld(true); onPressIn?.(event); }} onPressOut={event => { setHeld(false); onPressOut?.(event); }}
    style={[styles.target, typeof style === 'function' ? style(state) : style, pressed && styles.pressed, inactive && !bare && styles.disabled, !still && { transform: [{ scale }] }]}>
    <InactiveControl.Provider value={!!inactive}>{Children.map(typeof children === 'function' ? children(state) : children, child => {
      if (!inactive) return child;
      if (isValidElement<ActivityIndicatorProps>(child) && child.type === ActivityIndicator) return cloneElement(child, { color: colors.muted });
      return child;
    })}</InactiveControl.Provider>
  </AnimatedPressable>;
});

export const TextInput = forwardRef<ComponentRef<typeof NativeTextInput>, TextInputProps>(function TextInput({ style, onFocus, onBlur, onSelectionChange, onContentSizeChange, placeholderTextColor, ...props }, ref) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const own = useRef<ComponentRef<typeof NativeTextInput>>(null);
  useImperativeHandle(ref, () => own.current!);
  const typing = useTyping();
  const caret = useRef(0);
  return <NativeTextInput ref={own}
    onFocus={event => { setFocused(true); if (own.current) typing?.focus(own.current); onFocus?.(event); }}
    onBlur={event => { setFocused(false); if (own.current) typing?.blur(own.current); onBlur?.(event); }}
    onSelectionChange={event => { caret.current = event.nativeEvent.selection.end; onSelectionChange?.(event); }}
    onContentSizeChange={event => { if (props.multiline && own.current && caret.current >= (props.value?.length ?? 0) - 1) typing?.grow(own.current); onContentSizeChange?.(event); }} {...props} placeholderTextColor={placeholderTextColor ?? colors.muted} selectionColor={colors.action} style={[styles.input, style, focused && styles.focused, fontStyle(style)]} />;
});

// เลื่อนหน้าแล้วให้เมนูล่างขยับตาม
// room คือที่ว่างเหนือเนื้อหาที่ไม่นับเป็นระยะเลื่อน
function useBarScroll(bars: ReturnType<typeof useBars>, room: number) {
  const place = useRef<BarScroll>(TOP);
  const size = useRef({ content: 0, view: 0 });
  const dragging = useRef(false);
  const motion = bars?.fixed ? undefined : bars?.motion;
  // หน้าที่เพิ่งเปิดเริ่มแบบเห็นครบเสมอ
  useEffect(() => { motion?.show(); }, [motion]);
  if (!bars) return undefined;
  const insets = {
    scrollEventThrottle: 16,
    automaticallyAdjustsScrollIndicatorInsets: false,
    scrollIndicatorInsets: { top: bars.top, bottom: bars.bottom },
  };
  if (bars.fixed) return insets;
  const near = BACK_ROW;
  const travel = near + bars.bottom;
  const settle = () => { if (!dragging.current) bars.motion.settle(place.current, near); };
  return {
    ...insets,
    onScroll: ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!layoutMeasurement.height) return;
      size.current = { content: contentSize.height, view: layoutMeasurement.height };
      const max = contentSize.height - layoutMeasurement.height - room;
      const last = place.current;
      place.current = trackScroll(last, contentOffset.y - room, Math.max(0, max));
      // หน้าที่เลื่อนได้นิดเดียวไม่ต้องซ่อน
      if (max <= travel) { bars.motion.show(); return; }
      bars.motion.follow(place.current.y - last.y, travel);
      settle();
    },
    onScrollBeginDrag: () => { dragging.current = true; bars.motion.hold(); },
    onScrollEndDrag: () => { dragging.current = false; settle(); },
    // เนื้อหาสั้นลง เช่นหลังกรองรายการ หน้าอาจเลื่อนไม่ได้แล้ว แท็บที่ซ่อนอยู่สูง 0 ไม่นับ
    onContentSizeChange: (_width: number, height: number) => {
      if (height > 0 && size.current.view && height - size.current.view - room <= travel) bars.motion.show();
    },
  };
}

// ลากหน้าลงแล้วแป้นพิมพ์หุบตามนิ้ว Android ไม่มีแบบตามนิ้ว จึงหุบทันทีที่เลื่อน
const DISMISS = Platform.select({ ios: 'interactive', android: 'on-drag', default: 'none' } as const);

export const ScrollView = forwardRef<ComponentRef<typeof NativeScrollView>, ScrollViewProps>(function ScrollView({ contentContainerStyle, style, horizontal, refreshControl, children, ...props }, ref) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const context = useBars();
  const bars = horizontal ? null : context;
  const shown = useShown();
  const own = useRef<ComponentRef<typeof NativeScrollView>>(null);
  useImperativeHandle(ref, () => own.current!);
  const pullRoom = usePullRoom(own, bars && refreshControl ? refreshControl.props as RefreshControlProps : undefined);
  const { room, y } = pullRoom;
  const barScroll = useBarScroll(bars, room);
  const barHandlers: { onScrollBeginDrag?: () => void; onScrollEndDrag?: () => void; onContentSizeChange?: (width: number, height: number) => void } = barScroll && 'onScroll' in barScroll ? barScroll : {};
  const toTop = bars?.toTop ?? 0;
  const topped = useRef(toTop);
  useEffect(() => {
    if (topped.current === toTop) return;
    topped.current = toTop;
    if (shown) own.current?.scrollTo({ y: room, animated: !prefersStill() });
  }, [room, shown, toTop]);
  const { typing, covered, offset } = useReveal(own, bars?.top ?? 0);
  const [head, setHead] = useState(0);
  const [tall, setTall] = useState(() => Dimensions.get('screen').height);
  const pull = useMemo(() => ({ y: pullRoom.pulled, setHead }), [pullRoom.pulled]);
  const under = shown ? bars?.under : undefined;
  // room คือที่ว่างเหนือเนื้อหา เลื่อนเลยไปแล้วเนื้อหาถึงจะอยู่ใต้หัว
  const mark = useCallback(() => { under?.mark(offset.current > room + 1); }, [offset, room, under]);
  useLayoutEffect(mark, [mark]);
  const scrolled = useRef<ScrollViewProps['onScroll']>(undefined);
  useEffect(() => {
    scrolled.current = event => { offset.current = event.nativeEvent.contentOffset.y; mark(); pullRoom.moved(offset.current); (barScroll && 'onScroll' in barScroll ? barScroll : props).onScroll?.(event); };
  });
  // หัวหน้าต้องตรงกับนิ้วทุกเฟรม ให้ฝั่งเครื่องขยับเอง
  const [follow] = useState(() => Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true, listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => scrolled.current?.(event) }));
  const gutter = pageGutter(width);
  if (horizontal) return <NativeScrollView ref={own} scrollsToTop={false} keyboardShouldPersistTaps="handled" {...props} horizontal style={[styles.scroll, style]} contentContainerStyle={contentContainerStyle}>{children}</NativeScrollView>;
  const flat = StyleSheet.flatten(contentContainerStyle);
  const space = (edge: 'paddingTop' | 'paddingBottom') => Number(flat?.[edge] ?? flat?.paddingVertical ?? flat?.padding ?? 0);
  // หน้าที่ซ่อนอยู่ต้องรับรู้ตอนแป้นพิมพ์หุบด้วย ไม่งั้นที่ว่างที่เผื่อไว้จะค้าง
  return <PullContext.Provider value={pull}><TypingContext.Provider value={typing}><Animated.ScrollView ref={own} scrollsToTop={shown} automaticallyAdjustKeyboardInsets keyboardDismissMode={DISMISS} keyboardShouldPersistTaps="handled" {...props} style={[styles.scroll, style]}
    // สีหัวหน้าทับวงหมุนอยู่ ยกวงหมุนขึ้นมาข้างบน
    refreshControl={room ? undefined : refreshControl && bars ? cloneElement(refreshControl, { progressViewOffset: Math.max(head, bars.top), style: styles.spinner }) : refreshControl}
    scrollEventThrottle={16}
    {...barScroll}
    {...pullRoom.props}
    {...(room > 0 && {
      onLayout: ({ nativeEvent: { layout: box } }: LayoutChangeEvent) => { if (box.height) setTall(box.height); },
      onScrollBeginDrag: () => { barHandlers.onScrollBeginDrag?.(); pullRoom.events.onScrollBeginDrag(); },
      onScrollEndDrag: (event: NativeSyntheticEvent<NativeScrollEvent>) => { barHandlers.onScrollEndDrag?.(); pullRoom.events.onScrollEndDrag(event); },
      onMomentumScrollEnd: pullRoom.events.onMomentumScrollEnd,
      onContentSizeChange: (wide: number, high: number) => { barHandlers.onContentSizeChange?.(wide, high); pullRoom.place(); },
    })}
    onScroll={follow}
    contentContainerStyle={[styles.content, contentContainerStyle, { paddingHorizontal: gutter }, bars && { paddingTop: space('paddingTop') + bars.top + room, paddingBottom: space('paddingBottom') + bars.bottom }, covered > 0 && { paddingBottom: space('paddingBottom') + covered },
      // หน้าสั้นก็ต้องเลื่อนพ้นที่ว่างได้
      room > 0 && { minHeight: tall + room }]}>
    {children}
    {pullRoom.opened && <Animated.View pointerEvents="none" style={[styles.pulling, { top: Math.max(head, (bars?.top ?? 0) + room) - room / 2 - 14 }, pullRoom.middle]}><PullSpinner y={y} refreshing={!!refreshControl?.props.refreshing} color={String(refreshControl?.props.tintColor ?? colors.action)} /></Animated.View>}
  </Animated.ScrollView></TypingContext.Provider></PullContext.Provider>;
});

const useStyles = themed(({ colors }) => StyleSheet.create({
  focused: { borderColor: colors.action, boxShadow: `0 0 0 3px ${colors.focus}` },
  pressed: { opacity: 0.8 },
  target: { minHeight: layout.target, minWidth: 0 },
  disabled: { opacity: 1, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.outline },
  text: { color: colors.ink, fontSize: 16, lineHeight: 25, flexShrink: 1 },
  input: { minHeight: layout.target, color: colors.ink, backgroundColor: colors.surface, borderRadius: 12, fontSize: 16, lineHeight: 24, paddingHorizontal: 12 },
  scroll: { minWidth: 0 },
  spinner: { zIndex: 1 },
  pulling: { position: 'absolute', left: 0, right: 0, zIndex: 2 },
  content: { flexGrow: 1, width: '100%', maxWidth: layout.content, alignSelf: 'center' },
}));
