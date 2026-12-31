import { createElement, useState, type ReactElement, type ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ActivityIndicator, Animated } from 'react-native';
import { HOLD, PULL_ROOM, TRIGGER } from '../lib/pull-room';
import { keyboardEvent, mount, now, parts, phone, run, setReading, setStill, startClock, wait } from '../testing/phone';

const native = vi.hoisted(() => ({ scrollTo: vi.fn(), inputs: 0 }));
vi.mock('react-native', async () => {
  const { useImperativeHandle } = await import('react');
  const { part, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  type Props = Parameters<ReturnType<typeof part>>[0];
  const handled = (name: string, make: () => object) => {
    const Part = part(name);
    return Object.assign(function Handled(props: Props) { useImperativeHandle(props.ref as never, make, []); return Part(props); }, { displayName: name });
  };
  // หน้าเลื่อนอยู่บนสุดของจอ สูง 700 ช่องพิมพ์ช่องแรกอยู่ที่ 600 ช่องต่อไปอยู่ล่างลงไปทีละ 100
  const frame = { measureInWindow: (done: (...box: number[]) => void) => done(0, 0, 400, 700) };
  const scroll = () => ({ scrollTo: native.scrollTo, getInnerViewRef: () => ({}), getNativeScrollRef: () => frame });
  const input = () => { const y = 600 + 100 * native.inputs++; return { measureLayout: (_content: unknown, done: (...box: number[]) => void) => done(0, y, 300, 50) }; };
  return {
    ...real,
    View: part('View'), Text: part('Text'), Pressable: part('Pressable'), ActivityIndicator: part('ActivityIndicator'),
    TextInput: handled('TextInput', input), ScrollView: handled('ScrollView', scroll),
    Animated: { ...real.Animated, View: part('Animated.View'), ScrollView: handled('ScrollView', scroll), createAnimatedComponent: <T>(component: T) => component },
  };
});
vi.mock('expo-font', () => ({ isLoaded: () => true }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaFrame: () => ({ width: 400, height: 800 }), useSafeAreaInsets: () => phone.insets }));
vi.mock('../lib/preferences', () => ({ useScheme: () => 'light' }));

const { BarsProvider, useBarsHidden, useHidingBars } = await import('./Bars');
const { Scene, useReducedMotion } = await import('./motion');
const { themes } = await import('./theme');
const { Band } = await import('./Band');
const { PullSpinner } = await import('./PullSpinner');
const android = await import('./primitives');
phone.os = 'ios';
// @ts-expect-error ?ios ทำให้ได้ไฟล์เดิมอีกชุด
const ios: typeof android = await import('./primitives.tsx?ios');
const { colors } = themes.light;

type Style = Record<string, unknown>;
const flat = (style: unknown): Style => Object.assign({}, ...[style].flat(9).filter(Boolean) as Style[]);
type Handler = (event?: unknown, more?: unknown) => void;
const on = (name: string, at = 0) => parts<Record<string, unknown>>(name)[at];
const style = (name: string, at = 0) => flat(on(name, at)?.style);
const call = (name: string, action: string, ...input: unknown[]) => run(() => { (on(name)[action] as Handler)(...input as []); });
// นาฬิกาจริง ไว้รอให้ node ฟ้อง promise ที่พังแล้วไม่มีใครรับ
const realTick = setImmediate;
const draw = (screen: () => ReactNode) => mount(() => null, {}, screen);
const size = () => now((style('Pressable').transform as { scale: unknown }[])[0].scale);

beforeEach(async () => {
  startClock();
  Object.assign(phone, { os: 'android', width: 400, height: 800 });
  native.scrollTo.mockClear();
  native.inputs = 0;
  await mount(useReducedMotion, undefined);
  setStill(false);
});

it('กดปุ่มค้างแล้วยุบลง ปล่อยแล้วกลับ และบอกหน้าจอที่ใช้ปุ่มด้วย', async () => {
  const pressed: boolean[] = [], heard: string[] = [];
  await draw(() => createElement(android.Pressable, {
    onPressIn: () => { heard.push('กด'); }, onPressOut: () => { heard.push('ปล่อย'); },
    style: state => { pressed.push(state.pressed); return { padding: 4 }; },
  }));
  expect(size()).toBe(1);
  call('Pressable', 'onPressIn');
  await wait(200);
  expect(size()).toBeCloseTo(0.97);
  expect([style('Pressable').opacity, style('Pressable').padding, pressed.at(-1)]).toEqual([0.8, 4, true]);
  call('Pressable', 'onPressOut');
  await wait(300);
  expect([size(), style('Pressable').opacity, pressed.at(-1), heard]).toEqual([1, undefined, false, ['กด', 'ปล่อย']]);
});

it('แตะซ้ำระหว่างที่งานยังไม่เสร็จไม่นับ งานเสร็จหรือพังแล้วกดใหม่ได้', async () => {
  const jobs: { done: () => void; fail: (error: Error) => void }[] = [];
  const press = vi.fn(() => new Promise<void>((done, fail) => { jobs.push({ done, fail }); }));
  await draw(() => createElement(android.Pressable, { onPress: press }));
  call('Pressable', 'onPress');
  call('Pressable', 'onPress');
  expect(press).toHaveBeenCalledTimes(1);
  await run(async () => jobs[0].done());
  call('Pressable', 'onPress');
  expect(press).toHaveBeenCalledTimes(2);

  // งานที่พังยังต้องฟ้องเหมือนเดิม
  const watching = process.listeners('unhandledRejection');
  const lost = vi.fn();
  process.removeAllListeners('unhandledRejection');
  process.on('unhandledRejection', lost);
  try {
    await run(async () => { jobs[1].fail(new Error('พัง')); await new Promise(done => { realTick(done); }); });
  } finally {
    process.removeAllListeners('unhandledRejection');
    watching.forEach(listener => process.on('unhandledRejection', listener));
  }
  expect(lost).toHaveBeenCalledOnce();
  call('Pressable', 'onPress');
  expect(press).toHaveBeenCalledTimes(3);
});

it('ปุ่มที่ปิดเองระหว่างทำงาน เปิดกลับมาแล้วกดได้เลย ไม่ต้องรองานเก่า', async () => {
  const press = vi.fn(() => new Promise<void>(() => {}));
  let disabled = false;
  const screen = () => createElement(android.Pressable, { onPress: press, disabled });
  const page = await draw(screen);
  call('Pressable', 'onPress');
  disabled = true;
  await page.update({});
  disabled = false;
  await page.update({});
  call('Pressable', 'onPress');
  expect(press).toHaveBeenCalledTimes(2);
});

it('ปุ่มที่ทำเสร็จทันทีแตะรัวได้ทุกครั้ง', async () => {
  const press = vi.fn();
  await draw(() => createElement(android.Pressable, { onPress: press }));
  for (let i = 0; i < 3; i++) call('Pressable', 'onPress');
  expect(press).toHaveBeenCalledTimes(3);
});

it('แถวเต็มความกว้างไม่ยุบ และเครื่องที่ลดการเคลื่อนไหวก็ไม่ยุบ แต่ยังจางให้รู้ว่ากดโดน', async () => {
  await draw(() => createElement(android.Pressable, { still: true }));
  call('Pressable', 'onPressIn');
  await wait(200);
  expect([style('Pressable').transform, style('Pressable').opacity]).toEqual([undefined, 0.8]);
  startClock();
  setStill(true);
  await draw(() => createElement(android.Pressable));
  call('Pressable', 'onPressIn');
  await wait(200);
  expect([size(), style('Pressable').opacity]).toEqual([1, 0.8]);
});

it.each([{ disabled: true }, { accessibilityState: { disabled: true } }])('ปุ่มที่ปิดใช้ (%j) กดไม่ได้ ตัวหนังสือและวงหมุนข้างในเป็นสีจาง', async off => {
  const button = (props: object) => createElement(android.Pressable, props, createElement(android.Text, { style: { color: 'red' } }, 'ส่ง'), createElement(ActivityIndicator, { color: 'red' }));
  await draw(() => button(off));
  call('Pressable', 'onPressIn');
  await wait(200);
  expect([on('Pressable').disabled, style('Pressable').opacity, style('Pressable').borderWidth, size()]).toEqual([true, 1, 1, 1]);
  expect([style('Text').color, on('ActivityIndicator').color]).toEqual([colors.muted, colors.muted]);
  startClock();
  // ปุ่มที่ไม่มีกรอบของตัวเอง ปิดแล้วไม่มีกรอบโผล่มา
  await draw(() => button({ ...off, bare: true }));
  expect([on('Pressable').disabled, style('Pressable').borderWidth]).toEqual([true, undefined]);
  startClock();
  await draw(() => button({}));
  expect([on('Pressable').disabled, style('Text').color, on('ActivityIndicator').color]).toEqual([undefined, 'red', 'red']);
});

it.each<[string, object, string | undefined]>([
  ['มาเรียน', {}, 'Kanit-Regular'], ['มาเรียน', { fontWeight: '500' }, 'Kanit-Medium'], ['มาเรียน', { fontWeight: '600' }, 'Kanit-SemiBold'],
  ['มาเรียน', { fontWeight: '700' }, 'Kanit-Bold'], ['มาเรียน', { fontWeight: 'bold' }, 'Kanit-Bold'],
  ['CE360', { fontWeight: '600' }, 'Geist-SemiBold'], ['CE360 เช้า', {}, 'Kanit-Regular'],
  // ตัวจีนใช้ฟอนต์ของเครื่อง
  ['出勤', { fontWeight: '600' }, undefined], ['CE360，早上', {}, undefined],
])('%s %j ใช้ฟอนต์ %s', async (words, look, family) => {
  await draw(() => createElement(android.Text, { style: look }, words));
  expect(style('Text').fontFamily).toBe(family);
  // บอกน้ำหนักซ้ำกับฟอนต์ที่หนาอยู่แล้ว Android จะเปลี่ยนไปใช้ฟอนต์อื่น
  if (family) expect(style('Text').fontWeight).toBe('normal');
});

it('ตัวหนังสือที่ไม่ได้บอกความสูงบรรทัด สูงพอสำหรับสระและวรรณยุกต์', async () => {
  const height = async (look: object) => { startClock(); await draw(() => createElement(android.Text, { style: look }, 'ที่นี่')); return style('Text').lineHeight; };
  expect([await height({}), await height({ fontSize: 13 }), await height({ fontSize: 20, lineHeight: 22 })]).toEqual([24, 20, 22]);
});

// หน้าที่มีเมนูล่างสูง 60 แถบบนสูง 24 จอสูง 700
async function openPage({ of = android, fixed, still = false, children, ...props }: { of?: typeof android; fixed?: boolean; still?: boolean; children?: ReactNode } & Record<string, unknown> = {}) {
  setStill(still);
  const app = {} as { motion: ReturnType<typeof useHidingBars>; hidden: boolean; press: () => void };
  function App() {
    const motion = useHidingBars();
    const [toTop, setTop] = useState(0);
    Object.assign(app, { motion, hidden: useBarsHidden(motion), press: () => setTop(count => count + 1) });
    return createElement(BarsProvider, { top: 24, bottom: 60, motion, toTop, fixed, children: createElement(of.ScrollView, props, children) });
  }
  await draw(() => createElement(App));
  await wait(50);
  native.scrollTo.mockClear();
  let y = 0;
  const scroll = (to: number, height = 3000) => { y = to; call('ScrollView', 'onScroll', { nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 400, height }, layoutMeasurement: { width: 400, height: 700 } } }); };
  return {
    scroll, away: () => now(app.motion.away), hidden: () => app.hidden, press: () => run(app.press),
    // เลื่อนทีละเฟรม step คือระยะต่อเฟรม 8 คือปัดเร็ว 4 คือลากช้าๆ
    async drag(by: number, { step = 8, height }: { step?: number; height?: number } = {}) { for (let left = Math.abs(by); left > 0; left -= step) { await wait(16); scroll(y + Math.sign(by) * Math.min(step, left), height); } },
  };
}

it('เลื่อนอ่านลงไปเมนูล่างซ่อน เลื่อนขึ้นนิดเดียวเมนูกลับมา', async () => {
  const page = await openPage();
  await page.drag(400);
  expect(page.away()).toBe(1);
  expect(page.hidden()).toBe(true);
  await page.drag(-80);
  await wait(600);
  expect([page.away(), page.hidden()]).toEqual([0, false]);
});

it.each([[24, 1], [-24, 0]])('ลากช้าๆ เมนูขยับตามนิ้ว (%i) นิ้วค้างเมนูก็ค้าง ปล่อยแล้วไหลต่อไปทางที่เลื่อน', async (last, end) => {
  const page = await openPage();
  await page.drag(400);
  await wait(600);
  call('ScrollView', 'onScrollBeginDrag');
  await page.drag(-48, { step: 4 });
  await page.drag(last, { step: 4 });
  // เมนูซ่อนหมดเมื่อเลื่อน 112
  const held = 1 - (48 - last) / 112;
  expect(page.away()).toBeCloseTo(held);
  expect(page.hidden()).toBe(held > 0.5);
  await wait(1000);
  expect(page.away()).toBeCloseTo(held);
  call('ScrollView', 'onScrollEndDrag', { nativeEvent: { contentOffset: { y: 352 + last } } });
  await wait(600);
  expect(page.away()).toBe(end);
});

it('หน้าที่เลื่อนได้นิดเดียวไม่ซ่อนเมนู และกรองรายการจนหน้าสั้นแล้วเมนูกลับมาเอง', async () => {
  const short = await openPage();
  await short.drag(100, { height: 800 });
  await wait(600);
  expect(short.away()).toBe(0);
  startClock();
  const page = await openPage();
  await page.drag(400);
  await wait(600);
  expect(page.away()).toBe(1);
  // แท็บที่ซ่อนอยู่สูง 0 ไม่ใช่หน้าสั้น
  call('ScrollView', 'onContentSizeChange', 400, 0);
  call('ScrollView', 'onContentSizeChange', 400, 2000);
  await wait(600);
  expect(page.away()).toBe(1);
  call('ScrollView', 'onContentSizeChange', 400, 750);
  await wait(600);
  expect(page.away()).toBe(0);
});

it('หน้าซ้อนที่ไม่มีเมนูล่าง เลื่อนแล้วไม่มีอะไรซ่อน', async () => {
  const page = await openPage({ fixed: true, onScroll: vi.fn() });
  await page.drag(400);
  await wait(600);
  expect(page.away()).toBe(0);
});

it('เครื่องที่ลดการเคลื่อนไหว เมนูซ่อนและกลับทันทีเมื่อหยุดเลื่อน', async () => {
  const page = await openPage({ still: true });
  await page.drag(200);
  expect(page.away()).toBe(0);
  await wait(100);
  expect(page.away()).toBe(1);
  await page.drag(-40);
  await wait(100);
  expect(page.away()).toBe(0);
});

it('คนที่ใช้โปรแกรมอ่านหน้าจอ เห็นเมนูล่างตลอด', async () => {
  phone.reading = true;
  const page = await openPage();
  await page.drag(400);
  await wait(600);
  expect(page.away()).toBe(0);
  setReading(false);
  await page.drag(200);
  await wait(600);
  expect(page.away()).toBe(1);
  // เปิดกลางทาง เมนูที่ซ่อนอยู่กลับมา
  setReading(true);
  await wait(600);
  expect(page.away()).toBe(0);
});

it('กดแท็บเดิมซ้ำ หน้าเลื่อนขึ้นบนสุด', async () => {
  const page = await openPage();
  expect(native.scrollTo).not.toHaveBeenCalled();
  page.press();
  expect(native.scrollTo.mock.calls).toEqual([[{ y: 0, animated: true }]]);
});

const refresh = (refreshing = false, onRefresh = vi.fn()) => ({ onRefresh, refreshControl: createElement('refresh' as never, { refreshing, onRefresh, tintColor: 'navy' } as never) as ReactElement });

it('Android ดึงหน้าลงเห็นวงหมุน ปล่อยแล้วรีเฟรช และเนื้อหาเริ่มใต้แถบบนพอดี', async () => {
  const { onRefresh, refreshControl } = refresh();
  const page = await openPage({ refreshControl, contentContainerStyle: { paddingTop: 10, paddingBottom: 5 } });
  const inside = () => flat(on('ScrollView').contentContainerStyle);
  expect(inside()).toMatchObject({ paddingTop: 10 + 24 + PULL_ROOM, paddingBottom: 65, paddingHorizontal: 18 });
  // หน้าสั้นก็ต้องเลื่อนพ้นที่ว่างได้
  call('ScrollView', 'onLayout', { nativeEvent: { layout: { height: 0 } } });
  expect(inside().minHeight).toBe(800 + PULL_ROOM);
  call('ScrollView', 'onLayout', { nativeEvent: { layout: { height: 640 } } });
  expect(inside().minHeight).toBe(640 + PULL_ROOM);
  // วงหมุนของเครื่องไม่ใช้ ไม่งั้นจะมีสองวง
  expect(on('ScrollView').refreshControl).toBeUndefined();
  page.scroll(PULL_ROOM);
  expect(parts('Animated.View')).toHaveLength(0);
  call('ScrollView', 'onScrollBeginDrag');
  page.scroll(PULL_ROOM - 80);
  // วงหมุนหนึ่งวงมี 8 กลีบ
  expect(parts('View')).toHaveLength(8);
  expect(parts<{ style: unknown }>('View').every(petal => flat(petal.style).backgroundColor === 'navy')).toBe(true);
  call('ScrollView', 'onScrollEndDrag', { nativeEvent: { contentOffset: { y: PULL_ROOM - 80 } } });
  expect(onRefresh).toHaveBeenCalledTimes(1);
  await wait(50);
  expect(native.scrollTo).toHaveBeenLastCalledWith({ y: PULL_ROOM - HOLD, animated: true });
  // ปัดแรงแล้วหน้าไหลไปหยุดกลางที่ว่าง ไหลกลับเอง
  native.scrollTo.mockClear();
  page.scroll(PULL_ROOM - 30);
  call('ScrollView', 'onMomentumScrollEnd');
  await wait(100);
  expect(native.scrollTo).toHaveBeenLastCalledWith({ y: PULL_ROOM, animated: true });
  // กดแท็บเดิมซ้ำไม่เปิดที่ว่างค้าง
  page.press();
  expect(native.scrollTo).toHaveBeenLastCalledWith({ y: PULL_ROOM, animated: true });
  // เนื้อหายาวขึ้นหลังโหลด หน้ากลับไปอยู่ที่เดิม
  native.scrollTo.mockClear();
  call('ScrollView', 'onContentSizeChange', 400, 3000);
  await wait(50);
  expect(native.scrollTo.mock.calls).toEqual([[{ y: PULL_ROOM, animated: false }]]);
});

it('ดึงลงแล้วกลีบขึ้นทีละกลีบ ครบพอดีเมื่อถึงระยะรีเฟรช ระหว่างโหลดหมุนทีละกลีบ เสร็จแล้วค่อยหดหาย', async () => {
  const y = new Animated.Value(PULL_ROOM);
  const page = { refreshing: false };
  const drawn = await mount(() => null, {}, () => createElement(PullSpinner, { y, refreshing: page.refreshing, color: 'navy' }));
  const looks = () => parts<{ style: unknown }>('Animated.View').map(item => flat(item.style));
  const shades = () => looks().filter(look => look.width !== 28).map(petal => now(petal.opacity));
  const pull = (by: number) => { y.setValue(PULL_ROOM - by); return shades(); };
  expect(pull(20)).toEqual(Array(8).fill(0));
  expect(pull(42).map(shade => Number(shade.toFixed(2)))).toEqual([1, 1, 1, 1, 0, 0, 0, 0]);
  expect(pull(TRIGGER).map(shade => Number(shade.toFixed(2)))).toEqual(Array(8).fill(1));
  page.refreshing = true;
  await drawn.update({});
  const wheel = () => looks().find(look => look.width === 28)!;
  const turned = () => now((wheel().transform as { rotate: unknown }[])[1].rotate);
  y.setValue(PULL_ROOM - HOLD);
  expect(now(wheel().opacity)).toBe(1);
  const seen = new Set<unknown>();
  for (let at = 0; at < 900; at += 16) { await wait(16); seen.add(turned()); }
  expect([...seen].slice(0, 8)).toEqual(['0deg', '45deg', '90deg', '135deg', '180deg', '225deg', '270deg', '315deg']);
  // โหลดเสร็จแล้วยังหมุนต่อระหว่างหน้าไหลกลับ ไม่เปลี่ยนกลับเป็นกลีบตอนดึง
  page.refreshing = false;
  await drawn.update({});
  y.setValue(PULL_ROOM - 30);
  expect(now(wheel().opacity)).toBeCloseTo(0.5);
  y.setValue(PULL_ROOM);
  expect(now(wheel().opacity)).toBe(0);
});

it('iPhone ใช้วงหมุนของเครื่อง วางไว้ใต้หัวหน้า', async () => {
  phone.os = 'ios';
  await openPage({ of: ios, refreshControl: refresh().refreshControl, children: createElement(Band) });
  const wheel = () => (on('ScrollView').refreshControl as ReactElement<{ progressViewOffset: number; style: Style }>).props;
  expect(wheel()).toMatchObject({ progressViewOffset: 24, style: { zIndex: 1 } });
  expect(flat(on('ScrollView').contentContainerStyle).paddingTop).toBe(24);
  const band = (y: number, height: number) => call('Animated.View', 'onLayout', { nativeEvent: { layout: { y, height } } });
  band(24, 90);
  expect(wheel().progressViewOffset).toBe(114);
  // ดึงหน้าลง สีหัวหน้าอยู่กับที่ เลื่อนขึ้นก็ไปกับหน้า
  const stay = () => now((style('Animated.View').transform as { translateY: unknown }[])[0].translateY);
  const pull = (y: number) => call('ScrollView', 'onScroll', { nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 400, height: 3000 }, layoutMeasurement: { width: 400, height: 700 } } });
  pull(-50);
  expect(stay()).toBe(-50);
  pull(50);
  expect(stay()).toBe(0);
});

it('ลากหน้าแล้วแป้นพิมพ์หุบ iPhone หุบตามนิ้ว Android หุบทันที แตะปุ่มตอนแป้นเปิดอยู่กดติดครั้งเดียว', async () => {
  await openPage();
  expect([on('ScrollView').keyboardDismissMode, on('ScrollView').keyboardShouldPersistTaps]).toEqual(['on-drag', 'handled']);
  startClock();
  await openPage({ of: ios });
  expect(on('ScrollView').keyboardDismissMode).toBe('interactive');
});

it('แตะช่องพิมพ์แล้วหน้าเลื่อนให้พ้นแป้น พิมพ์หลายบรรทัดต่อท้ายหน้าเลื่อนตาม แก้ตรงกลางหน้าอยู่กับที่', async () => {
  const heard: string[] = [];
  const text = 'ป่วย มีไข้';
  await openPage({ children: createElement(android.TextInput, { multiline: true, value: text, onFocus: () => { heard.push('แตะ'); }, onBlur: () => { heard.push('ออก'); }, onContentSizeChange: () => { heard.push('สูงขึ้น'); } }) });
  const caret = (end: number) => call('TextInput', 'onSelectionChange', { nativeEvent: { selection: { start: end, end } } });
  const taller = () => { native.scrollTo.mockClear(); call('TextInput', 'onContentSizeChange', {}); return native.scrollTo.mock.calls.length; };
  expect([style('TextInput').borderColor, on('TextInput').placeholderTextColor]).toEqual([undefined, colors.muted]);
  call('TextInput', 'onFocus', {});
  expect(style('TextInput').borderColor).toBe(colors.action);
  keyboardEvent('keyboardDidShow', { endCoordinates: { screenY: 400 } });
  await wait(100);
  // ช่องจบที่ 650 แป้นอยู่ที่ 400
  expect(native.scrollTo).toHaveBeenLastCalledWith({ y: 270, animated: true });
  // เว้นท้ายหน้าเท่าที่แป้นบัง
  expect(flat(on('ScrollView').contentContainerStyle).paddingBottom).toBe(300);
  caret(text.length);
  expect(taller()).toBe(1);
  caret(3);
  expect(taller()).toBe(0);
  call('TextInput', 'onBlur', {});
  caret(text.length);
  expect(taller()).toBe(0);
  expect([style('TextInput').borderColor, heard]).toEqual([undefined, ['แตะ', 'สูงขึ้น', 'สูงขึ้น', 'ออก', 'สูงขึ้น']]);
});

it('ช่องบรรทัดเดียวความสูงไม่เปลี่ยน หน้าไม่เลื่อนตามระหว่างพิมพ์', async () => {
  await openPage({ children: createElement(android.TextInput, { value: 'ก' }) });
  call('TextInput', 'onFocus', {});
  keyboardEvent('keyboardDidShow', { endCoordinates: { screenY: 400 } });
  await wait(100);
  native.scrollTo.mockClear();
  call('TextInput', 'onSelectionChange', { nativeEvent: { selection: { start: 1, end: 1 } } });
  call('TextInput', 'onContentSizeChange', {});
  expect(native.scrollTo).not.toHaveBeenCalled();
});

it('รายการเลื่อนแนวนอนไม่ซ่อนเมนู และไม่แย่งการแตะแถบเวลาเพื่อกลับบนสุด', async () => {
  const onScroll = vi.fn();
  await openPage({ horizontal: true, onScroll });
  expect([on('ScrollView').horizontal, on('ScrollView').scrollsToTop, on('ScrollView').onScroll]).toEqual([true, false, onScroll]);
});

it('บอกหัวของหน้าเมื่อมีเนื้อหาเลื่อนขึ้นไปอยู่ข้างใต้ หน้าที่ซ่อนอยู่ไม่บอก กลับมาแสดงแล้วบอกที่ค้างไว้', async () => {
  const marks: boolean[] = [];
  const under = { mark: (on: boolean) => marks.push(on) } as never;
  const change = { from: 1, above: true } as const;
  let show = (_on: boolean) => {};
  function App() {
    const motion = useHidingBars();
    const [shown, setShown] = useState(true);
    show = setShown;
    return createElement(BarsProvider, { top: 24, bottom: 60, motion, toTop: 0, under, children: createElement(Scene, { shown, change, children: createElement(android.ScrollView, {}) }) });
  }
  await draw(() => createElement(App));
  const scroll = (y: number) => call('ScrollView', 'onScroll', { nativeEvent: { contentOffset: { x: 0, y }, contentSize: { width: 400, height: 3000 }, layoutMeasurement: { width: 400, height: 700 } } });
  expect(marks.at(-1)).toBe(false);
  scroll(1);
  expect(marks.at(-1)).toBe(false);
  scroll(40);
  expect(marks.at(-1)).toBe(true);
  run(() => show(false));
  const quiet = marks.length;
  scroll(80);
  expect(marks.length).toBe(quiet);
  run(() => show(true));
  expect(marks.slice(quiet)).toEqual([true]);
  scroll(0);
  expect(marks.at(-1)).toBe(false);
});
