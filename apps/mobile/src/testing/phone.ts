import { createRequire } from 'node:module';
import { act, Children, createElement, useId, useLayoutEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { vi } from 'vitest';

// รันโค้ดหน้าจอโดยไม่ต้องมีเครื่อง React ตัวจับนิ้ว และแอนิเมชันเป็นของจริง ของปลอมมีแค่ว่าเป็นเครื่องอะไร
export const phone = { os: 'android' as 'android' | 'ios' | 'web', still: false, reading: false, width: 400, height: 800, insets: { top: 0, right: 0, bottom: 0, left: 0 } };

// ตัวรวมไฟล์ของแอปแปลงฟอนต์กับรูปเป็นเลข ที่นี่ไม่มีตัวนั้น
for (const kind of ['.ttf', '.png']) createRequire(import.meta.url).extensions[kind] = module => { module.exports = 1; };

type Listener = (event: unknown) => void;
const keyboard = new Map<string, Set<Listener>>();
let typing = false;
export const keyboardEvent = (name: string, event: unknown = {}) => { typing = name.endsWith('Show'); act(() => { keyboard.get(name)?.forEach(listener => listener(event)); }); };
export const keyboardListeners = () => [...keyboard].filter(([, all]) => all.size).map(([name]) => name).sort();

const settings = new Set<{ name: string; listener: (on: boolean) => void }>();
const turn = (name: string, on: boolean) => act(() => settings.forEach(item => { if (item.name === name) item.listener(on); }));
// เปิดหรือปิดลดการเคลื่อนไหวในเครื่อง
export const setStill = (still: boolean) => { phone.still = still; turn('reduceMotionChanged', still); };
// เปิดหรือปิดโปรแกรมอ่านหน้าจอ
export const setReading = (reading: boolean) => { phone.reading = reading; turn('screenReaderChanged', reading); };

type Props = Record<string, unknown> & { children?: ReactNode };
const drawn = new Map<string, { name: string; props: Props }>();
let watcher: ((name: string, props: Props) => void) | null = null;
// ฟังทุกครั้งที่ชิ้นส่วนขึ้นจอ ตามลำดับจริง
export const watchDrawn = (next: typeof watcher) => { watcher = next; };
// ชิ้นส่วนที่ไม่ได้วาดจริง จำแค่ว่าตอนนี้อยู่บนจอด้วยค่าอะไร
export const part = (name: string) => Object.assign(function Part(props: Props) {
  const id = useId();
  useLayoutEffect(() => { drawn.set(id, { name, props }); watcher?.(name, props); });
  useLayoutEffect(() => () => { drawn.delete(id); }, [id]);
  return Children.map(props.children, child => typeof child === 'object' ? child : null);
}, { displayName: name });
export const parts = <T = Props>(name: string) => [...drawn.values()].filter(item => item.name === name).map(item => item.props as T);

// ปุ่มย้อนกลับของ Android ตัวที่เปิดทีหลังได้ก่อน คืน false คือไม่มีใครรับ แอปจะปิด
const backs = new Set<() => boolean>();
export const pressBack = () => { let taken = false; act(() => { taken = [...backs].reverse().some(listener => listener()); }); return taken; };

const app = { state: 'active', listeners: new Set<(state: string) => void>() };
// สลับไปแอปอื่นหรือกลับมา
export const turnApp = (state: 'active' | 'background') => { app.state = state; act(() => app.listeners.forEach(listener => listener(state))); };

// ใช้กับ vi.mock('react-native', reactNative)
export async function reactNative() {
  // ตัวจริงของ Android เปิดในเครื่องนี้ไม่ได้ ใช้ชุดเดียวกับที่เว็บใช้ ข้างในคือโค้ดเดียวกัน
  // @ts-expect-error แพ็กเกจนี้ไม่มีชนิดข้อมูลมาให้
  const real = await import('react-native-web');
  // ชุดเว็บสลับแอนิเมชันเป็นตัวปลอมเองเวลาอยู่ในเทสต์ หยิบตัวจริงมาใช้ตรงๆ
  // @ts-expect-error แพ็กเกจนี้ไม่มีชนิดข้อมูลมาให้
  const { default: Animated } = await import('react-native-web/dist/cjs/vendor/react-native/Animated/AnimatedImplementation');
  return {
    ...real,
    Animated: Animated.default ?? Animated,
    Platform: { get OS() { return phone.os; }, select: <T>(of: Record<string, T>) => of[phone.os] ?? of.default },
    Dimensions: { get: () => ({ width: phone.width, height: phone.height, scale: 1, fontScale: 1 }) },
    useWindowDimensions: () => ({ width: phone.width, height: phone.height, scale: 1, fontScale: 1 }),
    AccessibilityInfo: { addEventListener: (name: string, listener: (on: boolean) => void) => { const item = { name, listener }; settings.add(item); return { remove: () => settings.delete(item) }; }, isReduceMotionEnabled: async () => phone.still, isScreenReaderEnabled: async () => phone.reading },
    Appearance: { setColorScheme() {} },
    BackHandler: { addEventListener: (_name: string, listener: () => boolean) => { backs.add(listener); return { remove: () => backs.delete(listener) }; } },
    AppState: { get currentState() { return app.state; }, addEventListener: (_name: string, listener: (state: string) => void) => { app.listeners.add(listener); return { remove: () => app.listeners.delete(listener) }; } },
    Keyboard: {
      dismiss() {},
      isVisible: () => typing,
      addListener: (name: string, listener: Listener) => {
        const all = keyboard.get(name) ?? new Set();
        keyboard.set(name, all.add(listener));
        return { remove: () => all.delete(listener) };
      },
    },
  };
}

// React ต้องมีที่วาด แต่เทสต์ไม่ได้วาดอะไร มีแค่ช่องที่มันถามถึง
function stage() {
  const page = { nodeType: 9, addEventListener() {}, removeEventListener() {}, activeElement: null, defaultView: { HTMLIFrameElement: class {} } };
  const place = { nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: page, textContent: '', firstChild: null, lastChild: null, addEventListener() {}, removeEventListener() {} };
  return place as unknown as HTMLElement;
}

const opened = new Set<Root>();
// เวลาในเทสต์เดินเอง เรียกก่อนทุกเทสต์ หน้าของเทสต์ก่อนหน้าถูกปิดให้ด้วย
export function startClock() {
  vi.useFakeTimers({ now: new Date('2026-12-24T08:35:00+07:00') });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('requestAnimationFrame', (run: (at: number) => void) => setTimeout(() => run(Date.now()), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  act(() => opened.forEach(root => root.unmount()));
  opened.clear();
  app.state = 'active';
  phone.reading = false;
  typing = false;
}
export const run = (change: () => void) => act(change);
export const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

// around ใส่ของที่ครอบหน้าจอไว้ได้
export async function mount<P, T>(hook: (props: P) => T, props: P, around: (screen: ReactNode) => ReactNode = screen => screen) {
  const out = {} as { current: T };
  let root: Root;
  const Screen = ({ of }: { of: P }) => { out.current = hook(of); return null; };
  const draw = (next: P) => root.render(around(createElement(Screen, { of: next })));
  await act(async () => { root = createRoot(stage()); opened.add(root); draw(props); });
  return {
    out,
    update: (next: P) => act(async () => draw(next)),
    unmount: () => act(async () => root.unmount()),
  };
}

type Handlers = Record<string, unknown>;
type Call = (event: unknown) => unknown;
// นิ้วหนึ่งนิ้วบนจอ ส่งเข้าตัวจับนิ้วตามลำดับเดียวกับเครื่อง คืนค่าว่าใครได้รับการลาก
export function finger(handlers: Handlers, startX: number, startY = 300) {
  const begun = Date.now();
  let x = startX, y = startY, px = startX, py = startY, at = begun, before = begun, owns = false, blocks: unknown;
  const event = (active: boolean) => ({
    nativeEvent: { pageX: x, pageY: y, touches: active ? [{}] : [], changedTouches: [{}], timestamp: at },
    touchHistory: {
      indexOfSingleActiveTouch: 0, mostRecentTimeStamp: at, numberActiveTouches: active ? 1 : 0,
      touchBank: [{ touchActive: true, startPageX: startX, startPageY: startY, startTimeStamp: begun, currentPageX: x, currentPageY: y, currentTimeStamp: at, previousPageX: px, previousPageY: py, previousTimeStamp: before }],
    },
    persist() {}, cancelable: true, preventDefault() {}, stopPropagation() {},
  });
  const call = (name: string, active = true) => { let got: unknown; act(() => { got = (handlers[name] as Call | undefined)?.(event(active)); }); return got; };
  const take = () => { owns = true; blocks = call('onResponderGrant'); };
  const ask = (name: string) => Boolean(call(`on${name}ShouldSetResponderCapture`)) || Boolean(call(`on${name}ShouldSetResponder`));
  if (ask('Start')) take();
  return {
    get owns() { return owns; },
    // ห้ามการเลื่อนของเครื่องระหว่างลากไหม
    get blocks() { return blocks; },
    // ลากไปที่ระยะนี้จากจุดเริ่ม ทีละก้าวเหมือนนิ้วจริง
    move(dx: number, dy = 0, ms = 160) {
      const steps = Math.max(1, Math.round(ms / 16)), fromX = x, fromY = y;
      for (let step = 1; step <= steps; step += 1) {
        act(() => { vi.advanceTimersByTime(ms / steps); });
        before = at; px = x; py = y;
        x = fromX + (startX + dx - fromX) * step / steps; y = fromY + (startY + dy - fromY) * step / steps; at = Date.now();
        if (owns) call('onResponderMove');
        else if (ask('Move')) take();
      }
      return this;
    },
    hold(ms: number) { act(() => { vi.advanceTimersByTime(ms); }); return this; },
    release() { if (owns) call('onResponderRelease', false); owns = false; return this; },
    // เครื่องยึดการลากไป เช่น มีสายเข้า
    steal() { if (owns) call('onResponderTerminate', false); owns = false; return this; },
    lets: (name: string) => call(name),
  };
}

// ค่าที่แอนิเมชันอยู่ตอนนี้
export const now = (value: unknown) => (value as { __getValue: () => number }).__getValue();
