import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Dimensions, PanResponder } from 'react-native';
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

// ปัดซ้ายขวาเปลี่ยนเดือนในแผ่นที่เปิดทับ เนื้อหาขยับตามนิ้วเล็กน้อย สุดทางแล้วจะฝืน
export function useTurn({ can, onTurn }: {
  can: (by: -1 | 1) => boolean;
  onTurn: (by: -1 | 1) => void;
}) {
  const still = useReducedMotion();
  const live = useRef({ can, onTurn, still });
  useLayoutEffect(() => { live.current = { can, onTurn, still }; });
  const [turn] = useState(() => {
    const x = new Animated.Value(0);
    let moved = 0;
    const rest = () => {
      if (live.current.still) x.setValue(0);
      else Animated.timing(x, { toValue: 0, duration: MOTION.release, easing: SETTLE, useNativeDriver: true }).start();
    };
    let turning = false;
    const starts = (startX: number, dx: number, dy: number) => { turning = startsTurn(startX, Dimensions.get('window').width, dx, dy); return turning; };
    const pan = PanResponder.create({
      // Modal รับการแตะที่ว่างไปก่อน ปัดจากวันที่กดไม่ได้จะไม่มาถึงตรงนี้ จึงรับไว้ตั้งแต่แตะ
      onStartShouldSetPanResponder: () => { turning = false; return true; },
      onShouldBlockNativeResponder: () => turning,
      onMoveShouldSetPanResponder: (_event, { moveX, dx, dy }) => starts(moveX - dx, dx, dy),
      onPanResponderMove: (_event, { x0, dx, dy }) => {
        if (!turning && !starts(x0, dx, dy)) return;
        moved = Date.now(); x.setValue(live.current.can(dx < 0 ? 1 : -1) ? give(dx, 90) : 0);
      },
      onPanResponderRelease: (_event, { dx, vx }) => {
        if (!turning) return;
        const by = turnOf(dx, speedAt(vx, Date.now() - moved));
        if (by && live.current.can(by)) {
          live.current.onTurn(by);
          // ของใหม่เข้ามาจากฝั่งที่ปัดไปหา
          x.setValue(by * 28);
        }
        rest();
      },
      onPanResponderTerminate: rest,
      onPanResponderTerminationRequest: () => !turning,
    });
    return { x, handlers: pan.panHandlers };
  });
  return turn;
}

// ปัดขวาจากตรงไหนของหน้าก็ได้เพื่อย้อนกลับ ทั้งหน้าเลื่อนตามนิ้ว ส่วนปัดจากขอบจอของ Android เครื่องจัดการเอง
export function useBackSwipe({ enabled, held, width, page, onStart, onBack }: {
  enabled: boolean;
  // มีหน้าซ้อนอยู่ข้างในอีกชั้น ชั้นนั้นรับการปัดเอง
  held?: () => boolean;
  width: number;
  // เปลี่ยนเมื่อย้ายหน้า
  page: unknown;
  onStart: () => void;
  onBack: () => void;
}) {
  const still = useReducedMotion();
  const live = useRef({ enabled, held, width, onStart, onBack, still });
  useLayoutEffect(() => { live.current = { enabled, held, width, onStart, onBack, still }; });
  const [swipe] = useState(() => {
    const drag = new Animated.Value(0);
    const arrived = { current: false };
    // 1 ตอนมีหน้าซ้อนเปิดอยู่
    const covered = new Animated.Value(0);
    // กำลังจะเปิด และกำลังเลื่อนเข้ามา
    let opening = false;
    let arriving = false;
    // กำลังไหลไปหน้าใหม่ เรียกเพื่อไปให้ถึงทันที
    let leaving: (() => void) | null = null;
    let moved = 0;
    const slide = (to: number, speed: number, done?: () => void) => glide(drag, to, speed, live.current.still, done);
    const go = (speed: number) => {
      arriving = false;
      leaving = () => { leaving = null; arrived.current = true; live.current.onBack(); };
      slide(live.current.width, speed, () => leaving?.());
    };
    // เรียกก่อนเปิดหน้าซ้อน หน้าใหม่จะเริ่มจากนอกจอด้านขวาตั้งแต่เฟรมแรก
    const enter = () => {
      if (live.current.still) return;
      opening = true;
      drag.setValue(live.current.width);
      covered.setValue(1);
    };
    const leave = () => {
      if (leaving) return;
      live.current.onStart();
      go(0);
    };
    const pan = PanResponder.create({
      onMoveShouldSetPanResponder: (_event, { dx, dy }) => {
        if (!live.current.enabled || live.current.held?.() || arriving || covers || !startsBack(dx, dy)) return false;
        // ปัดซ้ำก่อนหน้าไหลจบ ไปให้ถึงก่อนแล้วค่อยรับการปัดนี้กับหน้าใหม่
        if (leaving) { leaving(); return false; }
        return true;
      },
      onPanResponderGrant: () => live.current.onStart(),
      onPanResponderMove: (_event, { dx }) => { moved = Date.now(); drag.setValue(Math.max(0, dx)); },
      onPanResponderRelease: (_event, { dx, vx }) => {
        const speed = speedAt(vx, Date.now() - moved);
        if (!goesBack(dx, speed, live.current.width)) { slide(0, speed); return; }
        go(speed);
      },
      onPanResponderTerminate: () => slide(0, 0),
      onPanResponderTerminationRequest: () => false,
    });
    const reset = (open: boolean) => {
      const slidOut = arrived.current && !open;
      leaving = null;
      arrived.current = false;
      // เปลี่ยนเป็นวิชาจริงระหว่างที่หน้ายังเลื่อนเข้ามา ปล่อยให้เลื่อนต่อ
      if (open && arriving && !opening) return;
      arriving = open && opening;
      opening = false;
      covered.setValue(open ? 1 : 0);
      if (arriving) { slide(0, 0, () => { arriving = false; }); return; }
      if (!slidOut) { drag.setValue(0); return; }
      // ในเครื่องจริงหน้าที่รูดออกไปถูกเอาออกช้ากว่าค่านี้ รอให้หายก่อนค่อยคืนตำแหน่ง จะได้ไม่กระพริบกลับมา
      let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => drag.setValue(0)); });
      return () => cancelAnimationFrame(frame);
    };
    return { handlers: pan.panHandlers, scene: { drag, arrived, covered }, enter, leave, reset };
  });
  useLayoutEffect(() => swipe.reset(enabled), [enabled, page, swipe]);
  return swipe;
}

// นิ้วสั่นนิดเดียวไม่นับเป็นการลากย้อน
const TURN_BACK = 10;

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
    // ระยะที่นิ้วไปแล้วตอนหน้าเริ่มขยับ
    let begun = 0;
    // กำลังไหลไปหน้าใหม่ เรียกเพื่อไปให้ถึงทันที
    let leaving: (() => void) | null = null;
    let moved = 0;
    const slide = (to: number, speed: number, done: () => void) => glide(pan, to, speed, live.current.still, done);
    // หน้าไม่ได้ขยับก็ไม่ต้องไหลกลับ ความเร็วจากนิ้วจะได้ไม่พาหน้าไป
    const stay = (speed: number) => { if (going) slide(0, speed, () => live.current.onEnd()); };
    const begin = (to: -1 | 1, at: number) => {
      by = to;
      begun = at;
      going = live.current.beside(by);
      if (going) live.current.onStart(by);
    };
    const responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_event, { dx, dy }) => {
        if (!live.current.enabled || covers || !isSideways(dx, dy)) return false;
        if (leaving) { leaving(); return false; }
        // พอเริ่มรับการลากแล้วระยะจะเริ่มนับใหม่จาก 0 ต้องจำทิศไว้ตั้งแต่ตรงนี้
        by = dx < 0 ? 1 : -1;
        return true;
      },
      onPanResponderGrant: () => begin(by, 0),
      onPanResponderMove: (_event, { dx }) => {
        moved = Date.now();
        // สุดแท็บแล้วหน้าอยู่นิ่ง แต่ยังรับการปัดไว้ ปล่อยนิ้วบนการ์ดจะได้ไม่กลายเป็นการกด
        // ลากย้อนกลับมาในการแตะเดิมก็ไปแท็บอีกฝั่งได้
        if (!going && by * dx > TURN_BACK) begin(by === 1 ? -1 : 1, dx);
        // เริ่มขยับแล้วไปได้ทางเดียวจนกว่าจะปล่อยนิ้ว
        if (going) pan.setValue(by * Math.min(0, Math.max(-live.current.width, by * (dx - begun))));
      },
      onPanResponderRelease: (_event, { dx, vx }) => {
        const speed = speedAt(vx, Date.now() - moved);
        if (!going || !goesBack(-by * (dx - begun), -by * speed, live.current.width)) { stay(speed); return; }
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
