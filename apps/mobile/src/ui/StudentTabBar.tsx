import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef} from 'react';
import {Animated, Easing, PanResponder, Platform, ScrollView, StyleSheet, View, type LayoutChangeEvent} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import {useBarsHidden, type BarMotion} from './Bars';
import {Covered, FLOW, MOTION, NAV_EASE, useReducedMotion} from './motion';
import {Pressable, Text} from './primitives';
import { themed, useTheme } from './theme';
import type { Tab } from '../lib/places';
import { give, isTabDrag, pillLeft, tabUnder } from '../lib/tab-drag';
import { useT } from '../lib/preferences';
import type { Me } from '../lib/types';
import { ProfileAvatar } from './ProfileAvatar';

export const TABS = [
  {key: 'home', label: 'ตารางเรียน', path: 'M8 3v4m8-4v4M4 10h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Zm3 9h3m2 0h3m-8 3h3'},
  {key: 'courses', label: 'รายวิชา', path: 'M12 5C9 3 5 3 3 4v15c3-1 6-1 9 1m0-15c3-2 7-2 9-1v15c-3-1-6-1-9 1V5Z'},
  {key: 'leave', label: 'การลา', path: 'M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6'},
  {key: 'account', label: 'บัญชี', path: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 22v-3a8 8 0 0 1 16 0v3'},
] as const;

// แคปซูลลอย ขอบในโค้งขนานกับขอบนอก
const inset = 5;
// แถบเลือกกว้างเลยช่องของแท็บออกไปข้างละเท่านี้ ตอนไหลจึงทับไอคอนข้างๆ ไป
const spill = 6;
const tabHeight = 52;
const capsuleHeight = tabHeight + inset * 2 + 2;
// iPhone ลอยใกล้ขีดล่างจอได้ ส่วน Android ต้องพ้นปุ่มของเครื่อง
const gapBelow = (bottom: number) => Platform.OS === 'ios' ? Math.max(12, bottom - 10) : bottom + 12;
export const tabBarSpace = (bottom: number) => capsuleHeight + gapBelow(bottom);
// แตะแล้วทั้งแถบขยายออกข้างละราว 8 จุด ปล่อยแล้วดีดกลับ
const HOP = {size: 1.048, spring: {stiffness: 300, damping: 17.3, mass: 1}};
// เงาฟุ้งขึ้นเหนือเมนูอีกหน่อย ซ่อนแล้วต้องพ้นจอไปด้วย
const shadowAbove = 24;

function TabItem({item, me, selected, current, localIndicator, wide, motion, onHold, onPress, onFocus, onLayout}: {
  item: typeof TABS[number];
  // ว่างคือยังโหลดบัญชีไม่เสร็จ
  me: Me | null;
  // แท็บที่เน้นสีอยู่ ระหว่างลากอาจยังไม่ใช่แท็บที่เปิด
  selected: boolean;
  current: boolean;
  localIndicator: boolean;
  wide: boolean;
  motion: boolean;
  // นิ้วแตะอยู่หรือปล่อยแล้ว
  onHold: (held: boolean) => void;
  onPress: () => void;
  onFocus: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
}) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [press] = useState(() => new Animated.Value(1));
  // ไอคอนเปลี่ยนตั้งแต่นิ้วแตะ ไม่ต้องรอปล่อย
  const [touched, setTouched] = useState(false);
  const lit = selected || touched;

  useEffect(() => {
    if (!motion) press.setValue(1);
    return () => press.stopAnimation();
  }, [motion, press]);

  const animatePress = (pressed: boolean) => {
    if (!motion) return;
    Animated.timing(press, {toValue: pressed ? 0.94 : 1, duration: pressed ? MOTION.press : MOTION.release, easing: Easing.out(Easing.cubic), useNativeDriver: true}).start();
  };

  return <Pressable
    still
    accessibilityRole="tab"
    accessibilityLabel={t(item.label)}
    accessibilityState={{selected: current}}
    onPress={onPress}
    onFocus={onFocus}
    onPressIn={() => { setTouched(true); if (wide) animatePress(true); else onHold(true); }}
    onPressOut={() => { setTouched(false); if (wide) animatePress(false); else onHold(false); }}
    onLayout={onLayout}
    style={wide ? styles.railTab : [styles.tab, localIndicator && selected && styles.selected]}
  >
    <Animated.View style={[styles.icon, wide && styles.railIcon, wide && selected && styles.selected, {transform: [{scale: press}]}]}>
      {item.key === 'account' ? <ProfileAvatar user={me} style={styles.avatar} textStyle={styles.initial} /> : <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke={lit ? colors.ink : colors.muted} strokeWidth={lit ? 2 : 1.7} strokeLinecap="round" strokeLinejoin="round"><Path d={item.path}/></Svg>}
    </Animated.View>
    {/* แถบล่างมีแค่ไอคอน ชื่ออ่านได้จาก accessibilityLabel */}
    {wide && <View style={styles.labelBox}><Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[styles.label, lit && styles.selectedLabel]}>{t(item.label)}</Text></View>}
  </Pressable>;
}

export function StudentTabBar({me, tab, wide, top, bottom, bars, covered, onNavigate}: {
  me: Me | null;
  tab: Tab;
  wide: boolean;
  top: number;
  bottom: number;
  bars: BarMotion;
  // มีหน้าซ้อนทับอยู่
  covered: boolean;
  onNavigate: (tab: Tab) => void;
}) {
  const styles = useStyles();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const positions = useRef<Partial<Record<Tab, number>>>({});
  const [lefts, setLefts] = useState<Partial<Record<Tab, number>>>({});
  const [tabWidth, setTabWidth] = useState(0);
  const [indicator] = useState(() => new Animated.Value(0));
  const previousTab = useRef<Tab | null>(null);
  const target = wide ? undefined : lefts[tab];
  const motion = !useReducedMotion();
  const [hover, setHover] = useState<Tab | null>(null);
  const [capsuleLeft, setCapsuleLeft] = useState(0);
  // ระยะที่แถบเลือกยังตามนิ้วไม่ทัน ตอนเริ่มลากจากแท็บอื่น
  const [lag] = useState(() => new Animated.Value(0));
  const [lift] = useState(() => new Animated.Value(0));
  const [hop] = useState(() => new Animated.Value(0));
  const held = useRef(false);
  const hold = (next: boolean) => {
    if (held.current === next) return;
    held.current = next;
    if (live.current.motion) Animated.spring(hop, {toValue: next ? 1 : 0, ...HOP.spring, useNativeDriver: true}).start();
    else hop.setValue(0);
  };
  const [pill] = useState(() => {
    const grow = lift.interpolate({inputRange: [0, 1], outputRange: [1, 1.06]});
    return {transform: [{translateX: Animated.add(indicator, lag)}, {scale: grow}]};
  });
  const scrolledAway = useBarsHidden(bars);
  const hidden = (scrolledAway || covered) && !wide;
  const down = useMemo(() => Animated.multiply(bars.away, tabBarSpace(bottom) + shadowAbove), [bars, bottom]);
  // กรอบเมนูเอนตามนิ้ว pull คือแรงลากตอนนี้ rebound คือระยะที่ยังดีดกลับไม่จบ
  const [pull] = useState(() => new Animated.ValueXY());
  const [rebound] = useState(() => new Animated.ValueXY());
  const [frame] = useState(() => {
    const x = Animated.add(pull.x, rebound.x);
    const stretch = (most: number) => x.interpolate({inputRange: [-20, 0, 20], outputRange: [most, 1, most], extrapolate: 'clamp'});
    const grow = hop.interpolate({inputRange: [0, 1], outputRange: [1, HOP.size]});
    return {transform: [{translateX: x}, {translateY: Animated.add(pull.y, rebound.y)}, {scaleX: Animated.multiply(grow, stretch(1.04))}, {scaleY: Animated.multiply(grow, stretch(0.965))}]};
  });
  const at = useRef({indicator: 0, lag: 0, reboundX: 0, reboundY: 0});
  useEffect(() => {
    const first = indicator.addListener(({value}) => { at.current.indicator = value; });
    const second = lag.addListener(({value}) => { at.current.lag = value; });
    const third = rebound.x.addListener(({value}) => { at.current.reboundX = value; });
    const fourth = rebound.y.addListener(({value}) => { at.current.reboundY = value; });
    return () => { indicator.removeListener(first); lag.removeListener(second); rebound.x.removeListener(third); rebound.y.removeListener(fourth); };
  }, [indicator, lag, rebound]);
  const dragging = useRef(false);
  const droppedAt = useRef(0);
  const slide = useCallback((to: number) => {
    const animation = Animated.timing(indicator, {toValue: to, duration: FLOW.duration, easing: FLOW.easing, useNativeDriver: true});
    animation.start();
    return animation;
  }, [indicator]);

  const order = TABS.map(({key}) => lefts[key]).filter(left => left !== undefined);
  const live = useRef({tab, order, tabWidth, capsuleLeft, motion, target, onNavigate});
  live.current = {tab, order, tabWidth, capsuleLeft, motion, target, onNavigate};
  const [pan] = useState(() => {
    const raise = (to: 0 | 1) => {
      hold(to === 1);
      if (!live.current.motion) { lift.setValue(0); return; }
      Animated.timing(lift, {toValue: to, duration: to ? MOTION.press : MOTION.release, easing: Easing.out(Easing.cubic), useNativeDriver: true}).start();
    };
    let pulled = {x: 0, y: 0};
    let over: Tab = 'home';
    const follow = (pageX: number, dx: number, dy: number) => {
      const {order, tabWidth, capsuleLeft, motion} = live.current;
      const reach = pageX - capsuleLeft - tabWidth / 2;
      // เลยแท็บริมไปแล้วแถบเลือกไปต่อไม่ได้ แรงที่เหลือไปดึงกรอบแทน
      const beyond = reach - pillLeft(pageX - capsuleLeft, order, tabWidth);
      pulled = motion ? {x: give(dx, 12) + give(beyond, 10), y: give(dy, 8)} : {x: 0, y: 0};
      pull.setValue(pulled);
      const x = pageX - capsuleLeft - pulled.x;
      indicator.setValue(pillLeft(x, order, tabWidth));
      over = TABS[tabUnder(x, order, tabWidth)].key;
      setHover(over);
    };
    const finish = (cancelled: boolean) => {
      dragging.current = false;
      droppedAt.current = Date.now();
      raise(0);
      rebound.setValue({x: pulled.x + at.current.reboundX, y: pulled.y + at.current.reboundY});
      pulled = {x: 0, y: 0};
      pull.setValue(pulled);
      Animated.spring(rebound, {toValue: {x: 0, y: 0}, stiffness: 240, damping: 18, mass: 1, useNativeDriver: true}).start();
      const {tab, motion, target, onNavigate} = live.current;
      const next = cancelled ? tab : over;
      setHover(null);
      if (next !== tab) onNavigate(next);
      else if (target !== undefined) { if (motion) slide(target); else indicator.setValue(target); }
    };
    return PanResponder.create({
      // แตะเฉยๆ ปล่อยให้ปุ่มรับ ลากเมื่อไหร่แถบทั้งแถบค่อยรับแทน
      onMoveShouldSetPanResponderCapture: (_event, {dx, dy}) => live.current.order.length === TABS.length && isTabDrag(dx, dy),
      onPanResponderGrant: (_event, {moveX, dx, dy}) => {
        dragging.current = true;
        const from = at.current.indicator + at.current.lag;
        indicator.stopAnimation();
        lag.stopAnimation();
        const {order, tabWidth, capsuleLeft, motion} = live.current;
        lag.setValue(motion ? from - pillLeft(moveX - capsuleLeft, order, tabWidth) : 0);
        follow(moveX, dx, dy);
        if (motion) Animated.timing(lag, {toValue: 0, duration: MOTION.release, easing: NAV_EASE, useNativeDriver: true}).start();
        raise(1);
      },
      onPanResponderMove: (_event, {moveX, dx, dy}) => follow(moveX, dx, dy),
      onPanResponderRelease: () => finish(false),
      onPanResponderTerminate: () => finish(true),
      onPanResponderTerminationRequest: () => false,
    });
  });
  useLayoutEffect(() => {
    if (target === undefined) {
      previousTab.current = null;
      return;
    }
    const shouldSlide = motion && previousTab.current !== null && previousTab.current !== tab;
    previousTab.current = tab;
    if (dragging.current) return;
    if (!shouldSlide) {
      indicator.setValue(target);
      return;
    }
    const animation = slide(target);
    return () => animation.stop();
  }, [indicator, motion, slide, tab, target]);
  const revealSelected = useCallback(() => {
    if (wide && positions.current[tab] !== undefined) scroll.current?.scrollTo({y: Math.max(0, positions.current[tab]! - 8), animated: false});
  }, [tab, wide]);
  useEffect(revealSelected, [revealSelected]);
  const items = TABS.map(item => <TabItem
    key={item.key}
    item={item}
    me={me}
    selected={(hover ?? tab) === item.key}
    current={tab === item.key}
    localIndicator={target === undefined}
    wide={wide}
    motion={motion}
    // ลากอยู่ปุ่มถูกแจ้งว่าปล่อย แต่นิ้วยังแตะแถบอยู่
    onHold={next => { if (!dragging.current) hold(next); }}
    // เลื่อนด้วยแป้นพิมพ์มาถึงตอนซ่อนอยู่ ต้องเห็นว่าอยู่ตรงไหน
    onFocus={bars.show}
    // เบราว์เซอร์นับการปล่อยนิ้วหลังลากเป็นการกดด้วย
    onPress={() => { if (Date.now() - droppedAt.current > 60) onNavigate(item.key); }}
    onLayout={event => {
      const {x, y, width} = event.nativeEvent.layout;
      if (wide) {
        positions.current[item.key] = y;
        if (item.key === tab) revealSelected();
      } else {
        setTabWidth(width);
        setLefts(current => current[item.key] === x ? current : {...current, [item.key]: x});
      }
    }}
  />);
  if (wide) return <View accessibilityRole="tablist" style={[styles.rail, {paddingTop: top, paddingBottom: Math.max(8, bottom)}]}>
    <ScrollView ref={scroll} scrollsToTop={false} style={styles.scroll} contentContainerStyle={styles.railContent} onLayout={revealSelected} onContentSizeChange={revealSelected}>{items}</ScrollView>
  </View>;
  // ตอนเลื่อนอ่านเมนูซ่อนลงใต้จอ
  return <Covered><Animated.View pointerEvents={hidden ? 'none' : 'box-none'} aria-hidden={hidden} accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
    style={[styles.floating, {paddingBottom: gapBelow(bottom), transform: [{translateY: down}]}]}>
    <View style={styles.center} onLayout={event => setCapsuleLeft(event.nativeEvent.layout.x)}>
      <Animated.View accessibilityRole="tablist" style={[styles.capsule, frame]} {...pan.panHandlers}>
        {target !== undefined && <Animated.View pointerEvents="none" style={[styles.indicator, styles.selected, {width: tabWidth + spill * 2}, pill]} />}
        {items}
      </Animated.View>
    </View>
  </Animated.View></Covered>;
}

const useStyles = themed(({ workspace, colors }) => StyleSheet.create({
  floating: {position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 28, alignItems: 'center'},
  center: {width: '100%', maxWidth: 420},
  capsule: {height: capsuleHeight, flexDirection: 'row', paddingVertical: inset, paddingHorizontal: inset + spill, borderRadius: capsuleHeight / 2, borderWidth: 1, borderColor: workspace.divider, backgroundColor: colors.surface, boxShadow: workspace.floatShadow},
  rail: {width: 112, flexShrink: 0, borderRightWidth: 1, borderColor: workspace.divider, backgroundColor: colors.surface, paddingHorizontal: 12, boxShadow: '0 -4px 18px rgba(22,42,62,0.05)'},
  scroll: {flex: 1},
  railContent: {paddingTop: 24},
  tab: {flex: 1, minWidth: 0, height: tabHeight, borderRadius: tabHeight / 2, alignItems: 'center', justifyContent: 'center'},
  railTab: {minHeight: 72, alignItems: 'center', gap: 2, marginBottom: 8, paddingVertical: 12},
  icon: {height: 27, alignItems: 'center', justifyContent: 'center'},
  railIcon: {width: 56, height: 30, borderRadius: 15},
  indicator: {position: 'absolute', top: inset, left: -spill, height: tabHeight, borderRadius: tabHeight / 2},
  selected: {backgroundColor: workspace.selectedStrong},
  avatar: {width: 25, height: 25, borderRadius: 12.5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill},
  initial: {fontSize: 13, lineHeight: 20, fontWeight: '600', color: colors.onAction},
  labelBox: {maxWidth: '100%'},
  label: {maxWidth: '100%', userSelect: 'none', fontSize: 12, lineHeight: 17, color: colors.muted, textAlign: 'center'},
  selectedLabel: {color: colors.onSelected, fontWeight: '600'},
}));
