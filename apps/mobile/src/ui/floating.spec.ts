import { createElement, createRef, Fragment, type ComponentProps, type ComponentRef, type RefObject } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { View } from 'react-native';
import { keyboardEvent, keyboardListeners, mount, now, parts, phone, run, setStill, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  return {
    ...real,
    View: part('View'), Text: part('Text'), Pressable: part('Pressable'), Modal: part('Modal'), ScrollView: part('ScrollView'),
    Animated: { ...real.Animated, View: part('Animated.View'), createAnimatedComponent: <T>(component: T) => component },
  };
});
vi.mock('expo-font', () => ({ isLoaded: () => true }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaFrame: () => ({ width: phone.width, height: phone.height }), useSafeAreaInsets: () => phone.insets }));
vi.mock('../lib/preferences', () => ({ useScheme: () => 'light', useT: () => (text: string) => text }));
vi.mock('./AppIcon', () => ({ AppIcon: () => null }));

const { useReducedMotion } = await import('./motion');
const { Popover } = await import('./Popover');
const { MonthCalendar } = await import('./MonthCalendar');

const list = (key: string) => createElement(Fragment, { key });
type Style = Record<string, unknown>;
type Props = Record<string, unknown>;
type Anchor = ComponentRef<typeof View>;
const flat = (style: unknown): Style => Object.assign({}, ...[style].flat(9).filter(Boolean) as Style[]);
const call = (props: Props | undefined, action: string, ...input: unknown[]) => run(() => { (props![action] as (...all: unknown[]) => void)(...input); });

beforeEach(async () => {
  startClock();
  Object.assign(phone, { os: 'android', width: 400, height: 800, insets: { top: 0, right: 0, bottom: 0, left: 0 } });
  await mount(useReducedMotion, undefined);
  setStill(false);
});

const modal = () => parts<Props>('Modal')[0];
const panel = () => parts<Props>('Animated.View').find(item => 'accessibilityViewIsModal' in item);
const at = () => { const { left, top, width, height, transformOrigin } = flat(panel()!.style); return { left, top, width, height, transformOrigin }; };
const seen = () => now(flat(panel()!.style).opacity);

async function popover(box = { x: 20, y: 100, width: 200, height: 48 }, more: Partial<ComponentProps<typeof Popover>> = {}) {
  const place = { ...box }, onClose = vi.fn();
  const anchor = createRef() as RefObject<Anchor>;
  anchor.current = { measureInWindow: (done: (...all: number[]) => void) => done(place.x, place.y, place.width, place.height) } as unknown as Anchor;
  let props = { open: false, children: list('หนึ่ง'), ...more };
  const screen = await mount(() => null, {}, () => createElement(Popover, { ...props, anchor, onClose }));
  const set = async (next: Partial<typeof props>) => { props = { ...props, ...next }; await screen.update({}); };
  return { set, onClose, place, screen, tall: (height: number) => call(parts<Props>('ScrollView')[0], 'onContentSizeChange', 200, height) };
}


it('รายการเปิดใต้กล่องที่กด รู้ความสูงแล้วจึงค่อยๆ ขึ้น ปิดแล้วจางก่อนหาย', async () => {
  const { set, tall } = await popover();
  expect(modal().visible).toBe(false);
  await set({ open: true });
  expect(modal().visible).toBe(true);
  await wait(400);
  expect(seen()).toBe(0);
  tall(150);
  await wait(400);
  // เครื่องยังไม่ได้ขึ้นหน้าต่างให้ เริ่มก่อนจะเห็นรายการโผล่มากลางทาง
  expect(seen()).toBe(0);
  call(modal(), 'onShow');
  await wait(48);
  expect(seen()).toBeGreaterThan(0);
  expect(seen()).toBeLessThan(1);
  await wait(400);
  expect(seen()).toBe(1);
  expect(at()).toEqual({ left: 20, top: 154, width: 200, height: 152, transformOrigin: 'top' });
  expect(panel()!.pointerEvents).toBe('auto');
  await set({ open: false });
  expect(modal().visible).toBe(true);
  expect(panel()!.pointerEvents).toBe('none');
  await wait(400);
  expect(modal().visible).toBe(false);
});

it('กล่องอยู่ล่างจอ รายการขึ้นไปอยู่ข้างบน ยาวเกินก็เลื่อนข้างในได้', async () => {
  const { set, tall } = await popover({ x: 20, y: 700, width: 200, height: 48 }, { maxHeight: 300 });
  await set({ open: true });
  tall(150);
  expect(at()).toMatchObject({ top: 542, height: 152, transformOrigin: 'bottom' });
  expect(parts<Props>('ScrollView')[0].bounces).toBe(false);
  tall(900);
  expect(at()).toMatchObject({ top: 394, height: 300 });
  expect(parts<Props>('ScrollView')[0].bounces).toBe(true);
});

it('แตะข้างนอก ปุ่มย้อนกลับ และท่าปิดของโปรแกรมอ่านหน้าจอ ปิดรายการได้ทั้งหมด', async () => {
  const { set, onClose } = await popover();
  await set({ open: true });
  call(parts<Props>('Pressable')[0], 'onPress');
  call(modal(), 'onRequestClose');
  call(panel(), 'onAccessibilityEscape');
  expect(onClose).toHaveBeenCalledTimes(3);
});

it('แป้นพิมพ์เปิดอยู่ รอให้หุบก่อนแล้ววางตามตำแหน่งใหม่', async () => {
  const { set, place } = await popover();
  await set({ open: true });
  await set({ open: false });
  await wait(400);
  keyboardEvent('keyboardDidShow');
  await set({ open: true });
  expect(modal().visible).toBe(false);
  place.y = 300;
  keyboardEvent('keyboardDidHide');
  expect(modal().visible).toBe(true);
  expect(at().top).toBe(354);
});

it('เครื่องไม่บอกว่าแป้นพิมพ์หุบ รายการก็ยังเปิด ปิดหน้าไปก่อนแล้วไม่มีอะไรค้าง', async () => {
  const { set, screen } = await popover();
  keyboardEvent('keyboardDidShow');
  await set({ open: true });
  await wait(450);
  expect(modal().visible).toBe(false);
  await wait(100);
  expect(modal().visible).toBe(true);
  expect(keyboardListeners()).toEqual(['keyboardDidHide']);
  await screen.unmount();
  expect(keyboardListeners()).toEqual([]);
});

it('ลดการเคลื่อนไหว รายการขึ้นและหายทันที', async () => {
  setStill(true);
  const { set, tall } = await popover();
  await set({ open: true });
  call(modal(), 'onShow');
  await wait(16);
  expect(seen()).toBe(0);
  tall(150);
  await wait(16);
  expect(seen()).toBe(1);
  await set({ open: false });
  await wait(16);
  expect(modal().visible).toBe(false);
});

it('ตอนกำลังปิด รายการเดิมยังอยู่ ไม่เปลี่ยนให้เห็นก่อนหาย', async () => {
  const { set, tall } = await popover(undefined, { children: list('หนึ่ง') });
  const shown = () => parts<{ children: { key: string } }>('ScrollView')[0].children.key;
  await set({ open: true });
  tall(150);
  await wait(400);
  await set({ children: list('สอง') });
  expect(shown()).toBe('สอง');
  await set({ open: false, children: list('สาม') });
  expect(shown()).toBe('สอง');
});

const days = () => parts<Props>('Pressable').filter(item => item.accessibilityState);
const day = (label: string) => days().find(item => String(item.accessibilityLabel).startsWith(label));
const chosen = () => days().filter(item => (item.accessibilityState as { selected: boolean }).selected).map(item => item.accessibilityLabel);
const texts = () => parts<{ children: unknown }>('Text').map(item => item.children);
const step = (label: string) => parts<Props>('Pressable').find(item => item.accessibilityLabel === label);
const calendar = async (first: ComponentProps<typeof MonthCalendar>) => {
  let props = first;
  const screen = await mount(() => null, {}, () => createElement(MonthCalendar, props));
  return async (next: object) => { props = { ...props, ...next } as typeof props; await screen.update({}); };
};

it('ปฏิทินเลือกวันเดียว เปิดที่เดือนของวันแรกที่เลือกได้ วันก่อนหน้ากดไม่ได้ กดวันเดิมคือเลิกเลือก', async () => {
  const onChange = vi.fn();
  const set = await calendar({ value: null, onChange, min: '2027-01-05' });
  expect(texts()).toContain('มกราคม 2570');
  expect(day('วันจันทร์ที่ 4 มกราคม')).toBeUndefined();
  expect(step('เดือนก่อน')).toBeUndefined();
  call(day('วันอังคารที่ 5 มกราคม'), 'onPress');
  expect(onChange).toHaveBeenLastCalledWith('2027-01-05');
  await set({ value: '2027-01-05' });
  expect(chosen()).toEqual(['วันอังคารที่ 5 มกราคม']);
  call(day('วันอังคารที่ 5 มกราคม'), 'onPress');
  expect(onChange).toHaveBeenLastCalledWith(null);
  call(step('เดือนถัดไป'), 'onPress');
  expect(texts()).toContain('กุมภาพันธ์ 2570');
  expect(step('เดือนก่อน')).toBeDefined();
  expect(day('วันจันทร์ที่ 1 กุมภาพันธ์')).toBeDefined();
});

it('ไม่กำหนดอะไรเลย ปฏิทินเปิดเดือนนี้', async () => {
  await calendar({ value: null, onChange: vi.fn() });
  expect(texts()).toContain('ธันวาคม 2569');
  expect(day('วันอังคารที่ 1 ธันวาคม')).toBeDefined();
});

it('เลิกเลือกแล้วยังอยู่เดือนเดิม วันที่เลือกไว้แต่เลยกำหนดแล้วยังกดเลิกเลือกได้', async () => {
  const onChange = vi.fn();
  const set = await calendar({ value: '2027-02-10', onChange });
  call(day('วันพุธที่ 10 กุมภาพันธ์'), 'onPress');
  await set({ value: null });
  expect(texts()).toContain('กุมภาพันธ์ 2570');
  await set({ value: '2027-02-10', min: '2027-02-15' });
  expect(day('วันอังคารที่ 9 กุมภาพันธ์')).toBeUndefined();
  call(day('วันพุธที่ 10 กุมภาพันธ์'), 'onPress');
  expect(onChange.mock.calls).toEqual([[null], [null]]);
});

const marks = new Map([['2026-11-30', 1], ['2026-12-03', 2], ['2026-12-10', 1]]);
const countLabel = (count: number) => `${count} คาบ`;

it('ปฏิทินเลือกช่วง เปิดเดือนล่าสุดที่มีคาบ เลื่อนได้ไม่เกินเดือนที่มีคาบ และบอกจำนวนคาบของวัน', async () => {
  await calendar({ value: null, onChange: vi.fn(), marks, countLabel });
  expect(texts()).toContain('ธันวาคม 2569');
  expect(texts()).toContain('แตะหนึ่งวัน หรือสองวันเพื่อเลือกเป็นช่วง');
  expect(days().map(item => item.accessibilityLabel).filter(label => String(label).includes('คาบ'))).toEqual(['วันพฤหัสบดีที่ 3 ธันวาคม, 2 คาบ', 'วันพฤหัสบดีที่ 10 ธันวาคม, 1 คาบ']);
  expect(days()).toHaveLength(10);
  expect(step('เดือนถัดไป')).toBeUndefined();
  call(step('เดือนก่อน'), 'onPress');
  expect(texts()).toContain('พฤศจิกายน 2569');
  expect(days()).toHaveLength(1);
  expect(step('เดือนก่อน')).toBeUndefined();
});

it('ตัวกรองอื่นทำให้เหลือคาบน้อยลง ปฏิทินย้ายไปเดือนที่ยังมีคาบ แต่วันที่เลือกไว้ยังเปิดดูได้', async () => {
  const [november, december] = [new Map([['2026-11-30', 1]]), new Map([['2026-12-03', 1]])];
  const set = await calendar({ value: null, onChange: vi.fn(), marks, countLabel });
  call(step('เดือนก่อน'), 'onPress');
  call(step('เดือนถัดไป'), 'onPress');
  await set({ marks: november });
  expect(texts()).toContain('พฤศจิกายน 2569');
  await set({ marks });
  call(step('เดือนก่อน'), 'onPress');
  await set({ marks: december });
  expect(texts()).toContain('ธันวาคม 2569');
  await set({ value: { from: '2026-11-20', to: '2026-11-20' } });
  expect(texts()).toContain('พฤศจิกายน 2569');
  expect(step('เดือนถัดไป')).toBeDefined();
});

it('กดวันแรกแล้วกดอีกวันได้เป็นช่วง ทุกวันในช่วงถูกเลือก และยังอยู่เดือนเดิม', async () => {
  const onChange = vi.fn();
  const set = await calendar({ value: null, onChange, marks, countLabel });
  call(day('วันพฤหัสบดีที่ 3 ธันวาคม'), 'onPress');
  expect(onChange).toHaveBeenLastCalledWith({ from: '2026-12-03', to: '2026-12-03' });
  await set({ value: { from: '2026-12-03', to: '2026-12-03' } });
  expect(texts().some(text => String(text).endsWith('แตะอีกวันเพื่อเลือกเป็นช่วง'))).toBe(true);
  call(day('วันเสาร์ที่ 5 ธันวาคม'), 'onPress');
  expect(onChange).toHaveBeenLastCalledWith({ from: '2026-12-03', to: '2026-12-05' });
  await set({ value: { from: '2026-12-03', to: '2026-12-05' } });
  expect(chosen()).toHaveLength(3);
  expect(texts().some(text => String(text).includes('แตะ'))).toBe(false);
  call(step('เดือนก่อน'), 'onPress');
  await set({ value: { from: '2026-11-30', to: '2026-12-05' } });
  expect(texts()).toContain('พฤศจิกายน 2569');
});

it('มีคาบวันเดียว ไม่ต้องบอกให้เลือกเป็นช่วง และไม่มีคาบเลยก็ไม่มีปฏิทิน', async () => {
  const set = await calendar({ value: null, onChange: vi.fn(), marks: new Map([['2026-12-03', 1]]), countLabel });
  expect(texts().some(text => String(text).includes('แตะ'))).toBe(false);
  expect(days()).toHaveLength(1);
  await set({ marks: new Map() });
  expect(texts()).toEqual([]);
});
