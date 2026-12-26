import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Easing, PanResponder, type LayoutChangeEvent, type View } from 'react-native';
import { isTabDrag, pillLeft, tabUnder } from '../lib/tab-drag';
import { MOTION, NAV_EASE, SETTLE, useReducedMotion } from './motion';

// เบราว์เซอร์นับการปล่อยนิ้วหลังลากเป็นการกดด้วย
const AFTER_DROP = 60;
// เปลี่ยนภาษาใช้เวลาจับภาพหน้าก่อน เกินนี้ถือว่าค่าไม่ได้เปลี่ยน
const GIVE_UP = 1000;

// แถบเลือกที่พื้นหลังลากตามนิ้วได้เหมือนเมนูล่าง ปล่อยตรงไหนได้ช่องนั้น ทุกช่องกว้างเท่ากัน
export function useDragSelect({ count, index, pad, enabled = true, onPick }: {
  count: number;
  index: number;
  // ระยะจากขอบแถบถึงช่องแรก
  pad: number;
  enabled?: boolean;
  onPick: (index: number) => void;
}) {
  const still = useReducedMotion();
  const [width, setWidth] = useState(0);
  const step = Math.max(0, (width - pad * 2) / count);
  // ช่องที่นิ้วอยู่ ตัวหนังสือเปลี่ยนสีตามก่อนปล่อย
  const [over, setOver] = useState<number | null>(null);
  const track = useRef<ComponentRef<typeof View>>(null);
  const live = useRef({ count, index, pad, enabled, onPick, still, step });
  useLayoutEffect(() => { live.current = { count, index, pad, enabled, onPick, still, step }; });
  const [drag] = useState(() => {
    // นับเป็นช่อง ไม่ใช่พิกเซล หมุนจอหรือเปลี่ยนขนาดแล้วยังตรง
    const place = new Animated.Value(index);
    // ระยะที่ยังตามนิ้วไม่ทัน ตอนเริ่มลากจากช่องอื่น
    const lag = new Animated.Value(0);
    const lift = new Animated.Value(0);
    const at = { place: index, lag: 0 };
    let heading = index;
    let dragging = false;
    let droppedAt = 0;
    let left: number | null = null;
    let under = index;
    let waiting: ReturnType<typeof setTimeout>;
    const slide = (to: number) => {
      heading = to;
      if (live.current.still) { place.setValue(to); return; }
      Animated.timing(place, { toValue: to, duration: MOTION.slide, easing: SETTLE, useNativeDriver: true }).start();
    };
    const raise = (to: 0 | 1) => {
      if (live.current.still) { lift.setValue(0); return; }
      Animated.timing(lift, { toValue: to, duration: to ? MOTION.press : MOTION.release, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    };
    const spot = (pageX: number) => {
      const { count, pad, step } = live.current;
      const lefts = Array.from({ length: count }, (_, item) => item * step);
      const x = pageX - left! - pad;
      return { place: pillLeft(x, lefts, step) / step, under: tabUnder(x, lefts, step) };
    };
    const follow = (pageX: number) => {
      const next = spot(pageX);
      place.setValue(next.place);
      under = next.under;
      setOver(under);
    };
    const finish = (cancelled: boolean) => {
      dragging = false;
      droppedAt = Date.now();
      raise(0);
      const { index, onPick } = live.current;
      const next = cancelled ? index : under;
      slide(next);
      if (next === index) { setOver(null); return; }
      clearTimeout(waiting);
      waiting = setTimeout(() => arrive(live.current.index), GIVE_UP);
      onPick(next);
    };
    const arrive = (to: number) => {
      if (dragging) return;
      clearTimeout(waiting);
      setOver(null);
      if (to !== heading) slide(to);
    };
    const locate = () => track.current?.measureInWindow(x => { left = x; });
    const pan = PanResponder.create({
      onStartShouldSetPanResponderCapture: () => { locate(); return false; },
      // แตะเฉยๆ ปล่อยให้ปุ่มรับ ลากเมื่อไหร่ทั้งแถบค่อยรับแทน และรับก่อนการปัดเปลี่ยนหน้า
      onMoveShouldSetPanResponderCapture: (_event, { dx, dy }) => live.current.enabled && left !== null && live.current.step > 0 && isTabDrag(dx, dy),
      onPanResponderGrant: (_event, { moveX }) => {
        dragging = true;
        clearTimeout(waiting);
        const from = at.place + at.lag;
        place.stopAnimation();
        lag.stopAnimation();
        const { still } = live.current;
        lag.setValue(still ? 0 : from - spot(moveX).place);
        follow(moveX);
        if (!still) Animated.timing(lag, { toValue: 0, duration: MOTION.release, easing: NAV_EASE, useNativeDriver: true }).start();
        raise(1);
      },
      onPanResponderMove: (_event, { moveX }) => follow(moveX),
      onPanResponderRelease: () => finish(false),
      onPanResponderTerminate: () => finish(true),
      onPanResponderTerminationRequest: () => false,
    });
    const listen = () => {
      const first = place.addListener(({ value }) => { at.place = value; });
      const second = lag.addListener(({ value }) => { at.lag = value; });
      return () => { place.removeListener(first); lag.removeListener(second); clearTimeout(waiting); };
    };
    return { x: Animated.add(place, lag), scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }), arrive, listen, locate, dropped: () => Date.now() - droppedAt < AFTER_DROP, handlers: pan.panHandlers };
  });
  useEffect(drag.listen, [drag]);
  useEffect(() => drag.arrive(index), [drag, index]);
  return {
    // แถบที่ลากได้
    track: { ref: track, collapsable: false, onLayout: (event: LayoutChangeEvent) => { setWidth(event.nativeEvent.layout.width); drag.locate(); }, ...drag.handlers },
    pill: step > 0 ? { width: step, transform: [{ translateX: Animated.multiply(drag.x, step) }, { scale: drag.scale }] } : null,
    shown: over ?? index,
    press: (item: number) => { if (!drag.dropped()) onPick(item); },
  };
}
