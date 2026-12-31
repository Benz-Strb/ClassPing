import { useState, type ComponentRef } from 'react';
import { Platform, useWindowDimensions, type View } from 'react-native';
import { useSafeAreaFrame, useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

// Android นับความสูงจอไม่รวมแถบเวลากับแถบล่าง ทั้งที่หน้าแอปวาดเต็มจอ
// ตอนเพิ่งเปิดแอปอาจยังวัดจอไม่ได้ ได้ 0 มาก่อน
function useFrameSize() {
  const frame = useSafeAreaFrame(), window = useWindowDimensions();
  return frame.width && frame.height ? frame : window;
}
export const useScreenSize: () => { width: number; height: number } = Platform.OS === 'android' ? useFrameSize : useWindowDimensions;

// Android นับแป้นพิมพ์ที่เปิดอยู่เป็นขอบล่างของจอด้วย เมนูล่างจะลอยขึ้นไปอยู่เหนือแป้นพิมพ์
// จึงใช้ค่าที่น้อยที่สุดที่เคยได้ จนกว่าขนาดหน้าต่างจะเปลี่ยน
function useBarInsets(): EdgeInsets {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [least, setLeast] = useState({ bottom: insets.bottom, width, height });
  const changed = least.width !== width || least.height !== height;
  if (changed || insets.bottom < least.bottom) setLeast({ bottom: insets.bottom, width, height });
  return changed || insets.bottom <= least.bottom ? insets : { ...insets, bottom: least.bottom };
}
export const useInsets: () => EdgeInsets = Platform.OS === 'android' ? useBarInsets : useSafeAreaInsets;

type Measured = Pick<ComponentRef<typeof View>, 'measureInWindow'>;
let root: Measured | null = null;
export const setRoot = (view: Measured | null) => { root = view; };

// ตำแหน่งนับจากมุมจอจริง Android นับจากใต้แถบเวลา จึงเทียบกับกล่องที่คลุมทั้งแอป
export function measureOnScreen(view: Measured, done: (x: number, y: number, width: number, height: number) => void) {
  const base = root;
  if (Platform.OS !== 'android' || !base) { view.measureInWindow(done); return; }
  base.measureInWindow((left, top) => view.measureInWindow((x, y, width, height) => done(x - left, y - top, width, height)));
}
