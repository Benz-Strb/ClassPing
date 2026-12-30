import { createContext, useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Animated, Platform, type NativeScrollEvent, type NativeSyntheticEvent, type RefreshControlProps, type ScrollView } from 'react-native';
import { PULL_ROOM, pullEnd, restAt } from '../lib/pull-room';
import { prefersStill } from './motion';

// ระยะที่หน้าถูกดึงลง และขอบล่างของหัวหน้า ให้หัวอยู่กับที่และวงหมุนขึ้นใต้หัว
export const PullContext = createContext<{ y: Animated.Value; setHead: (bottom: number) => void } | null>(null);

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;
// บอกตั้งแต่เปิดหน้า ค่าต้องเป็นตัวเดิมเสมอ ไม่งั้นหน้าจะเด้งกลับมาที่นี่ทุกครั้งที่วาดใหม่
const START = { x: 0, y: PULL_ROOM };
const STOPS = [PULL_ROOM];
// ไม่ขยับนานเท่านี้ถือว่าหยุดแล้ว
const STILL_MS = 100;

// Android ดึงเลยขอบบนไม่ได้ จึงเผื่อที่ว่างไว้เหนือเนื้อหา หน้าเริ่มที่ใต้ที่ว่างนี้และไหลกลับมาเองเมื่อปล่อย
export function usePullRoom(scroll: RefObject<ComponentRef<typeof ScrollView> | null>, control: RefreshControlProps | undefined) {
  const room = Platform.OS === 'android' && control ? PULL_ROOM : 0;
  const { refreshing = false, onRefresh } = control ?? {};
  const [y] = useState(() => new Animated.Value(room));
  const [pulled] = useState(() => room ? Animated.subtract(y, room) as unknown as Animated.Value : y);
  const live = useRef({ refreshing, onRefresh });
  useEffect(() => { live.current = { refreshing, onRefresh }; });
  const at = useRef(room);
  const touching = useRef(false);
  // วงหมุนมีเฉพาะตอนที่ว่างเปิดอยู่ ไม่งั้นเครื่องจะวาดจอใหม่ตลอดเวลา
  const [opened, setOpened] = useState(false);
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [settle] = useState(() => (busy: boolean) => {
    clearTimeout(later.current);
    const to = restAt(at.current, busy);
    if (!touching.current && to !== null) scroll.current?.scrollTo({ y: to, animated: !prefersStill() });
  });
  // Android แจ้งว่าหยุดทุกครั้งที่การไหลถูกคำสั่งใหม่ตัดด้วย สั่งไหลต่อทันทีจะตัดของตัวเองวนไม่จบ จึงรอให้นิ่งจริงก่อน
  const [rest] = useState(() => function whenStill() {
    const from = at.current;
    clearTimeout(later.current);
    later.current = setTimeout(() => { if (at.current === from) settle(live.current.refreshing); else whenStill(); }, STILL_MS);
  });
  useEffect(() => { if (room && !refreshing) settle(false); }, [refreshing, room, settle]);
  const frame = useRef(0);
  useEffect(() => () => { clearTimeout(later.current); cancelAnimationFrame(frame.current); }, []);
  const [events] = useState(() => ({
    onScrollBeginDrag: () => { touching.current = true; clearTimeout(later.current); },
    onScrollEndDrag: ({ nativeEvent }: ScrollEvent) => {
      touching.current = false;
      at.current = nativeEvent.contentOffset.y;
      const start = pullEnd(at.current) && !live.current.refreshing;
      if (start) live.current.onRefresh?.();
      // ปัดแรงหน้ายังไหลต่อ รอให้หยุดก่อน
      clearTimeout(later.current);
      later.current = setTimeout(() => settle(start || live.current.refreshing), 32);
    },
    onMomentumScrollEnd: () => { if (at.current < PULL_ROOM) rest(); },
  }));
  return {
    room, y, pulled, events, opened,
    moved: (raw: number) => { at.current = raw; if (room) setOpened(raw < room - 1); },
    // จอโตขึ้นตอนเปิดแอป ตำแหน่งที่ขอไว้จะถูกตัดให้สั้นลง เลื่อนกลับหลังวาดความสูงใหม่แล้ว
    place: () => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => { frame.current = requestAnimationFrame(() => {
        if (!touching.current && !live.current.refreshing && at.current < room) scroll.current?.scrollTo({ y: room, animated: false });
      }); });
    },
    props: room ? { contentOffset: START, snapToOffsets: STOPS, snapToStart: false, snapToEnd: false } : undefined,
    // ที่ว่างเปิดกว้างแค่ไหน วงหมุนอยู่กลางเสมอ
    middle: room ? { transform: [{ translateY: Animated.multiply(y, 0.5) }] } : undefined,
  };
}
