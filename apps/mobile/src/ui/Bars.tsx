import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Platform } from 'react-native';
import { followScroll, isFling, restingPlace, type BarScroll } from '../lib/scroll-hide';
import { GLIDE, useReducedMotion } from './motion';
import type { Under } from './under';

// ความสูงของหัวหน้าซ้อน และระยะบนสุดของทุกหน้าที่เมนูล่างยังไม่ซ่อน
export const BACK_ROW = 52;
// เวลาที่แถบไหลเองจนสุดระยะ
const GLIDE_MS = 420;
// ไม่มีการเลื่อนนานเท่านี้ถือว่าหน้าหยุดแล้ว
const STILL_MS = 90;

function createBars() {
  const away = new Animated.Value(0);
  let shown = 0;
  let heading: number | null = null;
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reading = false;
  let still = false;
  // รู้ตั้งแต่เริ่มไหล เมนูที่กำลังซ่อนกดไม่ได้ กำลังกลับมากดได้เลย
  let hidden = false;
  const watchers = new Set<() => void>();
  const hide = (next: boolean) => {
    if (hidden === next) return;
    hidden = next;
    watchers.forEach(watcher => watcher());
  };
  away.addListener(({ value }) => { shown = value; });

  const glide = (to: 0 | 1) => {
    clearTimeout(timer);
    hide(to === 1);
    if (heading === to || (heading === null && shown === to)) return;
    if (still) { away.setValue(to); shown = to; return; }
    heading = to;
    Animated.timing(away, { toValue: to, duration: Math.max(180, GLIDE_MS * Math.abs(to - shown)), easing: GLIDE, useNativeDriver: true })
      .start(({ finished }) => { if (finished) { heading = null; shown = to; } });
  };
  const show = () => glide(0);
  return {
    away,
    show,
    hidden: () => hidden,
    watch(watcher: () => void) {
      watchers.add(watcher);
      return () => { watchers.delete(watcher); };
    },
    follow(moved: number, travel: number) {
      if (reading || still || !moved) return;
      const now = Date.now();
      const elapsed = now - last;
      last = now;
      const to = moved > 0 ? 1 : 0;
      // กำลังไหลไปทางเดียวกันอยู่แล้ว ปล่อยให้ไหลจนจบ
      if (heading === to) return;
      if (isFling(moved, travel, elapsed)) { glide(to); return; }
      const next = followScroll(shown, moved, travel);
      if (next === shown) return;
      if (heading !== null) { away.stopAnimation(); heading = null; }
      shown = next;
      away.setValue(next);
      hide(next > 0.5);
    },
    settle(scroll: BarScroll, header: number) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (reading || scroll.y <= header) show();
        else if (still) glide(scroll.down ? 1 : 0);
        else if (heading === null) glide(restingPlace(shown, scroll, header));
      }, STILL_MS);
    },
    // นิ้วยังแตะอยู่ แถบค้างตามนิ้ว
    hold: () => clearTimeout(timer),
    configure(next: { reading?: boolean; still?: boolean }) {
      reading = next.reading ?? reading;
      still = next.still ?? still;
      if (reading) show();
    },
    stop: () => clearTimeout(timer),
  };
}
export type BarMotion = ReturnType<typeof createBars>;

interface Bars {
  // ความสูงของแถบเวลารวมหัวที่อยู่กับที่ และของเมนูล่าง เนื้อหาเว้นที่ไว้ให้เท่านี้
  top: number;
  bottom: number;
  motion: BarMotion;
  // เพิ่มทุกครั้งที่กดแท็บเดิมซ้ำ ให้หน้าที่เห็นอยู่เลื่อนขึ้นบนสุด
  toTop: number;
  // หน้าซ้อนไม่มีเมนูล่าง เลื่อนแล้วไม่มีอะไรต้องซ่อน
  fixed?: boolean;
  // บอกหัวของหน้าว่ามีเนื้อหาอยู่ข้างใต้
  under?: Under;
}
const BarsContext = createContext<Bars | null>(null);
export const useBars = () => useContext(BarsContext);

// เมนูล่างลอยทับเนื้อหา ตอนเลื่อนอ่านเมนูซ่อนลง โดยเนื้อหาไม่ขยับ
export function useHidingBars() {
  const still = useReducedMotion();
  const [motion] = useState(createBars);
  useEffect(() => { motion.configure({ still }); }, [motion, still]);
  useEffect(() => motion.stop, [motion]);
  // คนที่ใช้โปรแกรมอ่านหน้าจอต้องหาเมนูเจอเสมอ
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const update = (reading: boolean) => motion.configure({ reading });
    AccessibilityInfo.isScreenReaderEnabled().then(update).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', update);
    return () => subscription.remove();
  }, [motion]);
  return motion;
}

export const useBarsHidden = (motion: BarMotion) => useSyncExternalStore(motion.watch, motion.hidden, motion.hidden);

export function BarsProvider({ top, bottom, motion, toTop, fixed, under, children }: Bars & { children: ReactNode }) {
  const value = useMemo(() => ({ top, bottom, motion, toTop, fixed, under }), [top, bottom, motion, toTop, fixed, under]);
  return <BarsContext.Provider value={value}>{children}</BarsContext.Provider>;
}
