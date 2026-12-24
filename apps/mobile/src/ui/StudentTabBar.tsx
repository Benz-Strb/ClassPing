import {useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef} from 'react';
import {Animated, Easing, Platform, ScrollView, StyleSheet, View, type LayoutChangeEvent} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import {NAV_EASE, MOTION, useReducedMotion} from './motion';
import {Pressable, Text} from './primitives';
import { themed, useTheme } from './theme';
import { useT } from '../lib/preferences';
import type { Me } from '../lib/types';
import { ProfileAvatar } from './ProfileAvatar';

export const TABS = [
  {key: 'home', label: 'ตารางเรียน', path: 'M8 3v4m8-4v4M4 10h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Zm3 9h3m2 0h3m-8 3h3'},
  {key: 'courses', label: 'รายวิชา', path: 'M12 5C9 3 5 3 3 4v15c3-1 6-1 9 1m0-15c3-2 7-2 9-1v15c-3-1-6-1-9 1V5Z'},
  {key: 'leave', label: 'การลา', path: 'M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6'},
  {key: 'account', label: 'บัญชี', path: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 22v-3a8 8 0 0 1 16 0v3'},
] as const;
export type Tab = typeof TABS[number]['key'];

// แคปซูลลอย ขอบในโค้งขนานกับขอบนอก
const inset = 5;
const tabHeight = 52;
const capsuleHeight = tabHeight + inset * 2 + 2;
// iPhone ลอยใกล้ขีดล่างจอได้ ส่วน Android ต้องพ้นปุ่มของเครื่อง
const gapBelow = (bottom: number) => Platform.OS === 'ios' ? Math.max(12, bottom - 10) : bottom + 12;
export const tabBarSpace = (bottom: number) => capsuleHeight + gapBelow(bottom);

function TabItem({item, me, selected, localIndicator, wide, motion, onPress, onLayout}: {
  item: typeof TABS[number];
  me: Me;
  selected: boolean;
  localIndicator: boolean;
  wide: boolean;
  motion: boolean;
  onPress: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
}) {
  const t = useT();
  const styles = useStyles();
  const { colors } = useTheme();
  const [press] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (!motion) press.setValue(1);
    return () => press.stopAnimation();
  }, [motion, press]);

  const animatePress = (pressed: boolean) => {
    if (!motion) return;
    Animated.timing(press, {
      toValue: pressed ? 0.9 : 1, duration: pressed ? MOTION.press : MOTION.release,
      easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start();
  };

  return <Pressable
    still
    accessibilityRole="tab"
    accessibilityLabel={t(item.label)}
    accessibilityState={{selected}}
    onPress={onPress}
    onPressIn={() => animatePress(true)}
    onPressOut={() => animatePress(false)}
    onLayout={onLayout}
    style={wide ? styles.railTab : [styles.tab, localIndicator && selected && styles.selected]}
  >
    <Animated.View style={[styles.icon, wide && styles.railIcon, wide && selected && styles.selected, {transform: [{scale: press}]}]}>
      {item.key === 'account' ? <ProfileAvatar user={me} style={styles.avatar} textStyle={styles.initial} /> : <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke={selected ? colors.ink : colors.muted} strokeWidth={selected ? 2 : 1.7} strokeLinecap="round" strokeLinejoin="round"><Path d={item.path}/></Svg>}
    </Animated.View>
    <Text numberOfLines={1} maxFontSizeMultiplier={wide ? 1.3 : 1.15} style={[styles.label, selected && styles.selectedLabel]}>{t(item.label)}</Text>
  </Pressable>;
}

export function StudentTabBar({me, tab, wide, bottom, away, onNavigate}: {away: Animated.AnimatedInterpolation<number>; me: Me; tab: Tab; wide: boolean; bottom: number; onNavigate: (tab: Tab) => void}) {
  const styles = useStyles();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const positions = useRef<Partial<Record<Tab, number>>>({});
  const [lefts, setLefts] = useState<Partial<Record<Tab, number>>>({});
  const [tabWidth, setTabWidth] = useState(0);
  const [indicator] = useState(() => new Animated.Value(0));
  const previousTab = useRef<Tab | null>(null);
  const target = wide ? undefined : lefts[tab];
  const motion = !useReducedMotion();
  useLayoutEffect(() => {
    if (target === undefined) {
      previousTab.current = null;
      return;
    }
    const shouldSlide = motion && previousTab.current !== null && previousTab.current !== tab;
    previousTab.current = tab;
    if (!shouldSlide) {
      indicator.setValue(target);
      return;
    }
    const animation = Animated.timing(indicator, {
      toValue: target, duration: MOTION.nav, easing: NAV_EASE, useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [indicator, motion, tab, target]);
  const revealSelected = useCallback(() => {
    if (wide && positions.current[tab] !== undefined) scroll.current?.scrollTo({y: Math.max(0, positions.current[tab]! - 8), animated: false});
  }, [tab, wide]);
  useEffect(revealSelected, [revealSelected]);
  const items = TABS.map(item => <TabItem
    key={item.key}
    item={item}
    me={me}
    selected={tab === item.key}
    localIndicator={target === undefined}
    wide={wide}
    motion={motion}
    onPress={() => onNavigate(item.key)}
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
  if (wide) return <View accessibilityRole="tablist" style={[styles.rail, {paddingBottom: Math.max(8, bottom)}]}>
    <ScrollView ref={scroll} style={styles.scroll} contentContainerStyle={styles.railContent} onLayout={revealSelected} onContentSizeChange={revealSelected}>{items}</ScrollView>
  </View>;
  return <Animated.View pointerEvents="box-none" style={[styles.floating, {paddingBottom: gapBelow(bottom), transform: [{translateY: away}]}]}>
    <View accessibilityRole="tablist" style={styles.capsule}>
      {target !== undefined && <Animated.View pointerEvents="none" style={[styles.indicator, styles.selected, {width: tabWidth, transform: [{translateX: indicator}]}]} />}
      {items}
    </View>
  </Animated.View>;
}

const useStyles = themed(({ workspace, colors }) => StyleSheet.create({
  floating: {position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 28, alignItems: 'center'},
  capsule: {width: '100%', maxWidth: 420, height: capsuleHeight, flexDirection: 'row', padding: inset, borderRadius: capsuleHeight / 2, borderWidth: 1, borderColor: workspace.divider, backgroundColor: colors.surface, boxShadow: workspace.floatShadow},
  rail: {width: 112, flexShrink: 0, borderRightWidth: 1, borderColor: workspace.divider, backgroundColor: colors.surface, paddingHorizontal: 12, boxShadow: '0 -4px 18px rgba(22,42,62,0.05)'},
  scroll: {flex: 1},
  railContent: {paddingTop: 24},
  tab: {flex: 1, minWidth: 0, height: tabHeight, borderRadius: tabHeight / 2, alignItems: 'center', justifyContent: 'center'},
  railTab: {minHeight: 72, alignItems: 'center', gap: 2, marginBottom: 8, paddingVertical: 12},
  icon: {height: 27, alignItems: 'center', justifyContent: 'center'},
  railIcon: {width: 56, height: 30, borderRadius: 15},
  indicator: {position: 'absolute', top: inset, left: 0, height: tabHeight, borderRadius: tabHeight / 2},
  selected: {backgroundColor: workspace.selectedStrong},
  avatar: {width: 25, height: 25, borderRadius: 12.5, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill},
  initial: {fontSize: 13, lineHeight: 20, fontWeight: '600', color: colors.onAction},
  label: {maxWidth: '100%', fontSize: 11.5, lineHeight: 17, color: colors.muted, textAlign: 'center'},
  selectedLabel: {color: colors.onSelected, fontWeight: '600'},
}));
