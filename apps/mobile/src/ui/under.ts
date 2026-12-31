import { useSyncExternalStore } from 'react';
import { MOTION } from './motion';

// มีเนื้อหาเลื่อนขึ้นไปอยู่ใต้หัวของหน้าไหม หน้าอยู่บนสุดไม่มีอะไรให้เบลอ จะได้ไม่ต้องวาดเบลอทุกเฟรม
export function createUnder() {
  let on = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watchers = new Set<() => void>();
  const set = (next: boolean) => {
    if (on === next) return;
    on = next;
    watchers.forEach(watcher => watcher());
  };
  return {
    on: () => on,
    watch(watcher: () => void) {
      watchers.add(watcher);
      return () => { watchers.delete(watcher); };
    },
    // หน้าเดิมยังเห็นอยู่ระหว่างเปลี่ยนหน้า รอให้พ้นก่อนค่อยเลิกเบลอ
    mark(next: boolean) {
      clearTimeout(timer);
      if (next) set(true);
      else if (on) timer = setTimeout(() => set(false), MOTION.slide);
    },
    stop: () => clearTimeout(timer),
  };
}
export type Under = ReturnType<typeof createUnder>;

const always = () => () => {};
const yes = () => true;
export const useUnder = (under?: Under) => useSyncExternalStore(under?.watch ?? always, under?.on ?? yes, under?.on ?? yes);
