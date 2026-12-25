import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from './theme';

// จังหวะเดียวกันทั้งแอป เข้าเร็วแล้วค่อยๆ หยุด
export const SETTLE = Easing.bezier(0.2, 0.9, 0.3, 1);
export const MOTION = { press: 110, release: 220, slide: 340, enter: 380, stagger: 55 };
// แถบเมนูเคลื่อนช้าและนุ่มกว่าส่วนอื่น
// จังหวะเดียวกับเมนูข้างของเว็บ (--ease-out-soft)
export const NAV_EASE = Easing.bezier(0.22, 1, 0.36, 1);
// แถบเลือกในเมนูล่างไหลไปหาแท็บใหม่
export const FLOW = { duration: 250, easing: Easing.bezier(0.36, 0.04, 0.19, 1) };
export const GLIDE = Easing.bezier(0.45, 0, 0.15, 1);
const DISTANCE = 28;
// Android เปิดหน้าต่างของ Modal ช้ากว่าเนื้อหาข้างใน ขยับก่อนหน้าต่างขึ้นจะมองไม่เห็น ต้องรอ onShow
export const ON_SCREEN = Platform.OS !== 'android';

let reduced = true;
let watching = false;
const listeners = new Set<() => void>();
const update = (value: boolean) => { reduced = value; listeners.forEach(listener => listener()); };
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  if (!watching) {
    watching = true;
    AccessibilityInfo.addEventListener('reduceMotionChanged', update);
    AccessibilityInfo.isReduceMotionEnabled().then(update).catch(() => {});
  }
  return () => { listeners.delete(listener); };
};

// ถ้าเครื่องเปิดลดการเคลื่อนไหวไว้ ทุกอย่างเปลี่ยนทันที
export const prefersStill = () => reduced;
export const useReducedMotion = () => useSyncExternalStore(subscribe, () => reduced, () => true);

// ค่าที่เลื่อนตามตัวเลขที่ส่งมา ใช้กับแถบเลือกและสวิตช์
export function useSlide(to: number, duration = MOTION.slide) {
  const still = useReducedMotion();
  const [value] = useState(() => new Animated.Value(to));
  useEffect(() => {
    if (still) { value.setValue(to); return; }
    const animation = Animated.timing(value, { toValue: to, duration, easing: SETTLE, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [duration, still, to, value]);
  return value;
}

// ขยับจาก 0 ไป 1 ครั้งเดียวตอนขึ้นจอ
export function useEnter({ order = 0, still = false, duration = MOTION.enter } = {}) {
  const [value] = useState(() => new Animated.Value(still || reduced ? 1 : 0));
  const [plan] = useState(() => ({ skip: still || reduced, delay: Math.min(order, 6) * MOTION.stagger, duration }));
  useEffect(() => {
    if (plan.skip) return;
    const animation = Animated.timing(value, { toValue: 1, duration: plan.duration, delay: plan.delay, easing: SETTLE, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [plan, value]);
  return value;
}

// เนื้อหาที่มาแทนโครงระหว่างโหลดขึ้นแทนที่เดิมทันที ไม่ลอยเข้ามาซ้ำ ของที่เปิดทีหลังยังขยับตามปกติ
const InPlace = createContext(false);
export function Arrived({ waited, children }: { waited: boolean; children: ReactNode }) {
  const around = useContext(InPlace);
  const [inPlace, setInPlace] = useState(waited || around);
  useEffect(() => { setInPlace(false); }, []);
  return <InPlace.Provider value={inPlace}>{children}</InPlace.Provider>;
}
// เคยต้องรอข้อมูลมาก่อนไหม ใช้คู่กับ Arrived
export function useWaited(loading: boolean) {
  const [waited, setWaited] = useState(loading);
  if (loading && !waited) setWaited(true);
  return waited;
}

// เนื้อหาที่เพิ่งโหลดหรือเพิ่งเปิด ลอยขึ้นมาทีละชิ้นตาม order
export function Reveal({ order, still, rise = 12, style, children }: { order?: number; still?: boolean; rise?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const inPlace = useContext(InPlace);
  const enter = useEnter({ order, still: still ?? inPlace });
  return <Animated.View style={[style, { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [rise, 0] }) }] }]}>{children}</Animated.View>;
}

// หน้าที่เปิดลึกเข้าไปเลื่อนมาจากขวา ย้อนกลับเลื่อนมาจากซ้าย ใส่ key ให้ต่างกันในแต่ละหน้า
export type From = -1 | 0 | 1;
export function Page({ from, children }: { from: From; children: ReactNode }) {
  const enter = useEnter();
  const [start] = useState(from * DISTANCE);
  return <Animated.View style={[styles.fill, { opacity: enter, transform: [{ translateX: enter.interpolate({ inputRange: [0, 1], outputRange: [start, 0] }) }] }]}>{children}</Animated.View>;
}

// หน้าที่ค้างไว้ข้างหลังเพื่อเก็บสิ่งที่กรอกและตำแหน่งที่เลื่อนอยู่ ขยับเมื่อกลับมาแสดง
export interface SceneDrag { drag: Animated.Value; arrived: { current: boolean }; pan: Animated.Value; covered: Animated.Value }
// หน้าข้างหลังเลื่อนตามช้ากว่าและมืดกว่าเล็กน้อย จนสว่างเต็มเมื่อกลับมาถึง
const trailing = (drag: Animated.Value, width: number) => drag.interpolate({ inputRange: [0, width], outputRange: [-width / 4, 0], extrapolate: 'clamp' });
const dimming = (drag: Animated.Value, width: number) => drag.interpolate({ inputRange: [0, width], outputRange: [0.12, 0], extrapolate: 'clamp' });
export const SceneDragContext = createContext<SceneDrag | null>(null);

// ของที่ลอยอยู่บนหน้าหลัก เช่นเมนูล่าง ถูกหน้าซ้อนเลื่อนมาทับเหมือนอยู่ข้างใต้ ส่วนที่โดนทับถูกตัดออกตามขอบหน้า
export function Covered({ children }: { children: ReactNode }) {
  const { drag, covered } = useContext(SceneDragContext)!;
  const { width } = useWindowDimensions();
  const [outer, inner] = useMemo(() => {
    const off = Animated.multiply(covered, Animated.subtract(drag, width));
    return [off, Animated.subtract(Animated.multiply(covered, trailing(drag, width)), off)];
  }, [covered, drag, width]);
  return <Animated.View pointerEvents="box-none" style={[styles.scene, styles.clip, { transform: [{ translateX: outer }] }]}>
    <Animated.View pointerEvents="box-none" style={[styles.scene, { transform: [{ translateX: inner }] }]}>{children}</Animated.View>
  </Animated.View>;
}
// หน้าที่ค้างไว้ข้างหลังเลื่อนไม่ได้ และไม่นับเป็นหน้าที่แตะแถบเวลาแล้วเลื่อนขึ้นบนสุด
const ShownContext = createContext(true);
export const useShown = () => useContext(ShownContext);

// side คือหน้าของแท็บข้างๆ ตอนปัดเปลี่ยนแท็บ -1 อยู่ซ้าย 1 อยู่ขวา 0 คือไม่ได้อยู่ข้าง
// layer ใช้ตอนปัดย้อนกลับ over คือหน้าที่เลื่อนตามนิ้ว under คือหน้าที่โผล่มาข้างหลัง
export function Scene({ shown, from, side, layer, children }: { shown: boolean; from: From; side?: From; layer?: 'over' | 'under' | false; children: ReactNode }) {
  const swipe = useContext(SceneDragContext);
  const visible = useShown() && shown;
  const { width } = useWindowDimensions();
  const { workspace } = useTheme();
  const still = useReducedMotion();
  const [enter] = useState(() => new Animated.Value(shown && (reduced || from === 0 || layer === 'over') ? 1 : 0));
  // 1 ระหว่างที่มีหน้าอื่นเปิดทับอยู่ ปัดหน้านั้นออกแล้วหน้านี้โผล่ตาม
  const [beneath] = useState(() => new Animated.Value(0));
  const [unmoved] = useState(() => new Animated.Value(0));
  const drag = swipe?.drag ?? unmoved;
  const pan = side === undefined ? unmoved : swipe?.pan ?? unmoved;
  const [near] = useState(() => new Animated.Value(0));
  const [seat] = useState(() => new Animated.Value(0));
  const [onstage] = useState(() => new Animated.Value(shown ? 1 : 0));
  const under = layer === 'under' && !shown;
  const over = layer === 'over';
  useLayoutEffect(() => {
    // ซ่อนแล้วตั้งค่าเริ่มต้นไว้เลย ตอนกลับมาจะไม่กะพริบ
    if (!shown) { if (under) beneath.setValue(1); enter.setValue(0); return; }
    // หน้าซ้อนเลื่อนเข้ามาด้วย drag ทั้งหน้า ไม่ต้องจางเข้า
    if (over) { enter.setValue(1); return; }
    // ปัดกลับมาจนเห็นหน้านี้เต็มแล้ว ไม่ต้องเลื่อนเข้ามาซ้ำ
    if (still || swipe?.arrived.current) { enter.setValue(1); return; }
    const animation = Animated.timing(enter, { toValue: 1, duration: MOTION.slide, easing: SETTLE, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [beneath, enter, over, shown, still, swipe, under]);
  useLayoutEffect(() => { beneath.setValue(under ? 1 : 0); }, [beneath, under]);
  useLayoutEffect(() => {
    near.setValue(!shown && side ? 1 : 0);
    seat.setValue(!shown && side ? side * width : 0);
    onstage.setValue(shown || side ? 1 : 0);
  }, [near, onstage, seat, shown, side, width]);
  // ใช้ค่าชุดเดิมตลอดทั้งตอนซ่อนและแสดง สลับชุดกลางทางแล้วในเครื่องจริงหน้าจะค้างว่าง
  // เลื่อนมาถึงที่แล้วต้องวาดตรงที่ตั้งแต่เฟรมแรก ไม่งั้นหน้าจะเยื้องแล้วเด้งกลับ
  const slide = enter.interpolate({ inputRange: [0, 1], outputRange: [over || under || side || swipe?.arrived.current ? 0 : from * DISTANCE, 0] });
  const peek = Animated.multiply(beneath, drag.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }));
  const passing = Animated.multiply(near, pan.interpolate({ inputRange: [-1, 0, 1], outputRange: [1, 0, 1], extrapolate: 'clamp' }));
  const paged = Animated.multiply(onstage, Animated.add(pan, seat));
  const follow = over ? drag : Animated.multiply(beneath, trailing(drag, width));
  return <Animated.View pointerEvents={shown ? 'auto' : 'none'} accessibilityElementsHidden={!shown} importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'} style={[styles.scene, !shown && !side && styles.hidden,
    over && { backgroundColor: workspace.background },
    { opacity: Animated.add(Animated.add(enter, peek), passing), transform: [{ translateX: Animated.add(Animated.add(slide, follow), paged) }] }]}>
    <ShownContext.Provider value={visible}>{children}</ShownContext.Provider>
    {!over && <Animated.View pointerEvents="none" style={[styles.scene, styles.shade, { opacity: Animated.multiply(beneath, dimming(drag, width)) }]} />}
  </Animated.View>;
}

// ทิศที่หน้าใหม่ควรเลื่อนเข้ามา เทียบลำดับกับหน้าก่อน
export function useDirection(at: number): From {
  const [trail, setTrail] = useState<{ at: number; from: From }>({ at, from: 0 });
  if (trail.at === at) return trail.from;
  const from: From = at > trail.at ? 1 : -1;
  setTrail({ at, from });
  return from;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scene: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  clip: { overflow: 'hidden' },
  shade: { backgroundColor: '#000' },
  // ในเครื่องจริงถ้าใช้ display none หน้าจะเหลือขนาด 0 แล้วตำแหน่งที่เลื่อนไว้หาย จึงซ่อนด้วยความโปร่งใสแทน
  hidden: Platform.OS === 'web' ? { display: 'none' } : {},
});
