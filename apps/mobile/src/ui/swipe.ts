import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Dimensions, PanResponder, Platform } from 'react-native';
import { goesBack, isSideways, speedAt, startsBack, startsTurn, turnOf } from '../lib/swipe';
import { give } from '../lib/tab-drag';
import { MOTION, SETTLE, useReducedMotion } from './motion';

// แผ่นที่เปิดทับอยู่ส่งการลากมาถึงหน้าข้างหลังด้วย เปิดอยู่จึงไม่ให้หน้าข้างหลังรับ
let covers = 0;
export function useCover(open: boolean) {
  useEffect(() => {
    if (!open) return;
    covers += 1;
    return () => { covers -= 1; };
  }, [open]);
}

// ปล่อยนิ้วแล้วไหลต่อด้วยความเร็วเดียวกับนิ้ว ไม่เด้งเลยปลายทาง
function glide(value: Animated.Value, to: number, speed: number, still: boolean, done?: () => void) {
  if (still) { value.setValue(to); done?.(); return; }
  Animated.spring(value, { toValue: to, velocity: speed * 1000, stiffness: 1000, damping: 500, mass: 3, overshootClamping: true, restDisplacementThreshold: 4, restSpeedThreshold: 10, useNativeDriver: true })
    .start(({ finished }) => { if (finished) done?.(); });
}

// ปัดซ้ายขวาเปลี่ยนวันหรือเดือน เนื้อหาขยับตามนิ้วเล็กน้อย สุดทางแล้วจะฝืน
export function useTurn({ behind = false, can, onTurn }: {
  // อยู่ในหน้าหลัก ไม่ใช่ในแผ่นที่เปิดทับ
  behind?: boolean;
  can: (by: -1 | 1) => boolean;
  onTurn: (by: -1 | 1) => void;
}) {
  const still = useReducedMotion();
  const live = useRef({ behind, can, onTurn, still });
  useLayoutEffect(() => { live.current = { behind, can, onTurn, still }; });
  const [turn] = useState(() => {
    const x = new Animated.Value(0);
    let moved = 0;
    const rest = () => {
      if (live.current.still) x.setValue(0);
      else Animated.timing(x, { toValue: 0, duration: MOTION.release, easing: SETTLE, useNativeDriver: true }).start();
    };
    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_event, { moveX, dx, dy }) => !(live.current.behind && covers) && startsTurn(moveX - dx, Dimensions.get('window').width, dx, dy),
      onPanResponderMove: (_event, { dx }) => { moved = Date.now(); x.setValue(give(dx, live.current.can(dx < 0 ? 1 : -1) ? 90 : 24)); },
      onPanResponderRelease: (_event, { dx, vx }) => {
        const by = turnOf(dx, speedAt(vx, Date.now() - moved));
        if (by && live.current.can(by)) {
          live.current.onTurn(by);
          // ของใหม่เข้ามาจากฝั่งที่ปัดไปหา
          x.setValue(by * 28);
        }
        rest();
      },
      onPanResponderTerminate: rest,
      onPanResponderTerminationRequest: () => false,
    });
    return { x, handlers: pan.panHandlers };
  });
  return turn;
}

// ปัดขวาจากตรงไหนของหน้าก็ได้เพื่อย้อนกลับ ทั้งหน้าเลื่อนตามนิ้ว Android มีท่านี้ในเครื่องอยู่แล้ว
export function useBackSwipe({ enabled, width, page, onStart, onBack }: {
  enabled: boolean;
  width: number;
  // เปลี่ยนเมื่อย้ายหน้า
  page: unknown;
  onStart: () => void;
  onBack: () => void;
}) {
  const still = useReducedMotion();
  const live = useRef({ enabled, width, onStart, onBack, still });
  useLayoutEffect(() => { live.current = { enabled, width, onStart, onBack, still }; });
  const [swipe] = useState(() => {
    const drag = new Animated.Value(0);
    const arrived = { current: false };
    // 1 ตอนมีหน้าเปิดทับอยู่
    const covered = new Animated.Value(0);
    // กำลังไหลไปหน้าใหม่ เรียกเพื่อไปให้ถึงทันที
    let leaving: (() => void) | null = null;
    let moved = 0;
    const slide = (to: number, speed: number, done?: () => void) => glide(drag, to, speed, live.current.still, done);
    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_event, { dx, dy }) => {
        if (Platform.OS === 'android' || !live.current.enabled || covers || !startsBack(dx, dy)) return false;
        // ปัดซ้ำก่อนหน้าไหลจบ ไปให้ถึงก่อนแล้วค่อยรับการปัดนี้กับหน้าใหม่
        if (leaving) { leaving(); return false; }
        return true;
      },
      onPanResponderGrant: () => live.current.onStart(),
      onPanResponderMove: (_event, { dx }) => { moved = Date.now(); drag.setValue(Math.max(0, dx)); },
      onPanResponderRelease: (_event, { dx, vx }) => {
        const { width: full } = live.current;
        const speed = speedAt(vx, Date.now() - moved);
        if (!goesBack(dx, speed, full)) { slide(0, speed); return; }
        leaving = () => { leaving = null; arrived.current = true; live.current.onBack(); };
        slide(full, speed, () => leaving?.());
      },
      onPanResponderTerminate: () => slide(0, 0),
      onPanResponderTerminationRequest: () => false,
    });
    const reset = (open: boolean) => { leaving = null; arrived.current = false; covered.setValue(open ? 1 : 0); drag.setValue(0); };
    return { handlers: pan.panHandlers, scene: { drag, arrived }, covered, reset };
  });
  // หน้าใหม่ขึ้นแล้วค่อยคืนตำแหน่ง จะได้ไม่เห็นหน้าเก่ากระพริบกลับมา
  useLayoutEffect(() => { swipe.reset(enabled); }, [enabled, page, swipe]);
  return swipe;
}

// ปัดซ้ายขวาในหน้าแรกของแท็บเพื่อไปแท็บข้างๆ หน้าข้างๆ เลื่อนเข้ามาติดกันตามนิ้ว
export function useTabSwipe({ enabled, width, page, beside, arrived, onStart, onSettle, onEnd, onArrive }: {
  enabled: boolean;
  width: number;
  page: unknown;
  // มีแท็บอยู่ทางนั้นไหม
  beside: (by: -1 | 1) => boolean;
  arrived: { current: boolean };
  onStart: (by: -1 | 1) => void;
  // ปล่อยนิ้วแล้วและกำลังไปแท็บนั้น
  onSettle: (by: -1 | 1) => void;
  // ไม่ได้เปลี่ยนแท็บ
  onEnd: () => void;
  onArrive: (by: -1 | 1) => void;
}) {
  const still = useReducedMotion();
  const live = useRef({ enabled, width, beside, onStart, onSettle, onEnd, onArrive, still });
  useLayoutEffect(() => { live.current = { enabled, width, beside, onStart, onSettle, onEnd, onArrive, still }; });
  const [swipe] = useState(() => {
    const pan = new Animated.Value(0);
    let by: -1 | 1 = 1;
    let going = false;
    // กำลังไหลไปหน้าใหม่ เรียกเพื่อไปให้ถึงทันที
    let leaving: (() => void) | null = null;
    let moved = 0;
    const slide = (to: number, speed: number, done: () => void) => glide(pan, to, speed, live.current.still, done);
    const stay = (speed: number) => slide(0, speed, () => { if (going) live.current.onEnd(); });
    const responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_event, { dx, dy }) => {
        if (!live.current.enabled || covers || !isSideways(dx, dy)) return false;
        if (leaving) { leaving(); return false; }
        // พอเริ่มรับการลากแล้วระยะจะเริ่มนับใหม่จาก 0 ต้องจำทิศไว้ตั้งแต่ตรงนี้
        by = dx < 0 ? 1 : -1;
        return true;
      },
      onPanResponderGrant: () => {
        going = live.current.beside(by);
        if (going) live.current.onStart(by);
      },
      onPanResponderMove: (_event, { dx }) => {
        moved = Date.now();
        // ไปได้ทางเดียวจนกว่าจะปล่อยนิ้ว สุดแท็บแล้วจะฝืน
        pan.setValue(going ? by * Math.min(0, Math.max(-live.current.width, by * dx)) : give(dx, 24));
      },
      onPanResponderRelease: (_event, { dx, vx }) => {
        const speed = speedAt(vx, Date.now() - moved);
        if (!going || !goesBack(-by * dx, -by * speed, live.current.width)) { stay(speed); return; }
        leaving = () => { leaving = null; arrived.current = true; live.current.onArrive(by); };
        live.current.onSettle(by);
        slide(-by * live.current.width, speed, () => leaving?.());
      },
      onPanResponderTerminate: () => stay(0),
      onPanResponderTerminationRequest: () => false,
    });
    const reset = () => { leaving = null; pan.setValue(0); };
    return { handlers: responder.panHandlers, pan, reset };
  });
  useLayoutEffect(() => { swipe.reset(); }, [page, swipe]);
  return swipe;
}
