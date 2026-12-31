import { createElement, type ComponentProps } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Me } from '../lib/types';
import type { Tab } from '../lib/places';
import { finger, mount, now, parts, phone, run, setStill, startClock, wait } from '../testing/phone';

const native = vi.hoisted(() => ({ scrollTo: vi.fn() }));
vi.mock('react-native', async () => {
  const { useImperativeHandle } = await import('react');
  const { part, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  const Scroll = part('ScrollView');
  const ScrollView = (props: Parameters<typeof Scroll>[0]) => { useImperativeHandle(props.ref as never, () => ({ scrollTo: native.scrollTo }), []); return Scroll(props); };
  return {
    ...real,
    View: part('View'), Text: part('Text'), Pressable: part('Pressable'), ScrollView,
    Animated: { ...real.Animated, View: part('Animated.View'), createAnimatedComponent: <T>(component: T) => component },
  };
});
vi.mock('react-native-svg', async () => { const { part } = await import('../testing/phone'); return { default: part('Svg'), Path: part('Path') }; });
vi.mock('expo-font', () => ({ isLoaded: () => true }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaFrame: () => ({ width: 400, height: 800 }), useSafeAreaInsets: () => phone.insets }));
vi.mock('../lib/preferences', () => ({ useScheme: () => 'light', useT: () => (text: string) => text }));
vi.mock('./motion', async original => ({ ...await original<object>(), Covered: (await import('../testing/phone')).part('Covered') }));
vi.mock('./ProfileAvatar', async () => ({ ProfileAvatar: (await import('../testing/phone')).part('ProfileAvatar') }));

const { useReducedMotion } = await import('./motion');
const { useHidingBars } = await import('./Bars');
const { themes } = await import('./theme');
const { StudentTabBar, TABS, tabBarSpace } = await import('./StudentTabBar');

type Props = Record<string, unknown>;
const flat = (style: unknown): Props => Object.assign({}, ...[style].flat(9).filter(Boolean) as Props[]);
const call = (props: Props | undefined, action: string, ...input: unknown[]) => run(() => { (props![action] as (...all: unknown[]) => void)(...input); });
const transform = (style: unknown, name: string) => now((flat(style).transform as Props[]).find(item => name in item)![name]);

const names = TABS.map(({ label }) => label as string);
const items = () => parts<Props>('Pressable');
const item = (label: string) => items().find(one => one.accessibilityLabel === label)!;
const pill = () => parts<Props>('Animated.View').find(one => one.pointerEvents === 'none' && 'width' in flat(one.style) && !('paddingBottom' in flat(one.style)));
const at = () => transform(pill()!.style, 'translateX');
const capsule = () => parts<Props>('Animated.View').find(one => one.accessibilityRole === 'tablist')!;
const floating = () => parts<Props>('Animated.View').find(one => 'aria-hidden' in one)!;
// ไอคอนที่เน้นสีอยู่ แท็บบัญชีเป็นรูปจึงไม่นับ
const lit = () => parts<Props>('Svg').flatMap((one, index) => one.stroke === themes.light.colors.ink ? [names[index]] : []);

// กรอบเมนูเริ่มที่ 28 แต่ละแท็บกว้าง 80 เริ่มที่ 11
const place = (label: string, x = 11 + 80 * names.indexOf(label)) => call(item(label), 'onLayout', { nativeEvent: { layout: { x, y: 100 * names.indexOf(label), width: 80 } } });
async function open(more: Partial<ComponentProps<typeof StudentTabBar>> = {}) {
  const onNavigate = vi.fn(), bars = (await mount(useHidingBars, undefined)).out.current;
  let props = { me: {} as Me, tab: 'home' as Tab, wide: false, top: 0, bottom: 0, bars, covered: false, onNavigate, ...more };
  const screen = await mount(() => null, {}, () => createElement(StudentTabBar, props));
  const set = async (next: Partial<typeof props>) => { props = { ...props, ...next }; await screen.update({}); };
  return { set, onNavigate, bars, settle: () => { names.forEach(label => place(label)); if (!props.wide) call(parts<Props>('View').find(one => one.onLayout), 'onLayout', { nativeEvent: { layout: { x: 28 } } }); } };
}

beforeEach(async () => {
  startClock();
  phone.os = 'android';
  native.scrollTo.mockClear();
  await mount(useReducedMotion, undefined);
  setStill(false);
});

it('รู้ตำแหน่งแท็บแล้วแถบเลือกอยู่ใต้แท็บที่เปิดทันที เปลี่ยนแท็บค่อยไหลไป', async () => {
  const { set, settle } = await open({ tab: 'courses' });
  expect(pill()).toBeUndefined();
  settle();
  expect(at()).toBe(91);
  expect(flat(pill()!.style).width).toBe(92);
  await set({ tab: 'leave' });
  await wait(100);
  expect(at()).toBeGreaterThan(91);
  expect(at()).toBeLessThan(171);
  await wait(300);
  expect(at()).toBe(171);
  expect(items().map(one => (one.accessibilityState as Props).selected)).toEqual([false, false, true, false]);
  expect(lit()).toEqual(['การลา']);
});

it('ลดการเคลื่อนไหว แถบเลือกไปอยู่ใต้แท็บใหม่ทันที กดแล้วไอคอนไม่ยุบ', async () => {
  setStill(true);
  const { set, settle } = await open();
  settle();
  await set({ tab: 'account' });
  expect(at()).toBe(251);
  call(item('บัญชี'), 'onPressIn', {});
  await wait(200);
  expect(parts<Props>('Animated.View').filter(one => 'height' in flat(one.style) && flat(one.style).height === 27).every(one => transform(one.style, 'scale') === 1)).toBe(true);
});

it('แตะแท็บไหนไอคอนเน้นตั้งแต่นิ้วแตะ ปล่อยแล้วเลิกเน้น กดแล้วไปแท็บนั้น', async () => {
  const { settle, onNavigate } = await open();
  settle();
  call(item('การลา'), 'onPressIn', {});
  expect(lit()).toEqual(['ตารางเรียน', 'การลา']);
  call(item('การลา'), 'onPressOut', {});
  expect(lit()).toEqual(['ตารางเรียน']);
  call(item('การลา'), 'onPress', {});
  expect(onNavigate.mock.calls).toEqual([['leave']]);
});

const size = () => transform(capsule().style, 'scaleX') as number;
const icon = (label: string) => transform(parts<Props>('Animated.View').filter(one => flat(one.style).height === 27)[names.indexOf(label)].style, 'scale');

it.each([['ที่เปิดอยู่ซ้ำ', 'ตารางเรียน', 'home'], ['อื่น', 'การลา', 'leave']] as const)('แตะแท็บ%s ทั้งแถบเมนูเด้งขยาย ปล่อยแล้วดีดกลับเท่าเดิม ไอคอนไม่ยุบสวนทาง', async (_which, label, key) => {
  const { set, settle, onNavigate } = await open();
  settle();
  call(item(label), 'onPressIn', {});
  // แตะเร็วแค่ไหนเครื่องก็นับว่ากดอย่างน้อย 130 ms
  await wait(130);
  expect(size()).toBeGreaterThan(1.04);
  expect(transform(capsule().style, 'scaleY')).toBeCloseTo(size());
  expect(icon(label)).toBe(1);
  call(item(label), 'onPress', {});
  // หน้าเปลี่ยนก่อนเครื่องแจ้งว่าปล่อยนิ้ว
  await set({ tab: key });
  call(item(label), 'onPressOut', {});
  await wait(200);
  expect(size()).toBeLessThan(1);
  await wait(1000);
  expect(size()).toBeCloseTo(1);
  expect(at()).toBe(11 + 80 * names.indexOf(label));
  expect(onNavigate.mock.calls).toEqual([[key]]);
});

it('แตะแล้วลากต่อ แถบเมนูใหญ่ค้างไว้ตลอดจนปล่อยนิ้ว ไม่ยุบกลางทาง', async () => {
  const { settle } = await open();
  settle();
  call(item('ตารางเรียน'), 'onPressIn', {});
  await wait(130);
  const one = finger(capsule(), 28 + 11 + 40, 780).move(80);
  // แถบรับการลากไปแล้ว ปุ่มจึงถูกแจ้งว่าปล่อย
  call(item('ตารางเรียน'), 'onPressOut', {});
  // แถบยืดตามแรงลากด้วย ดูพื้นที่รวมแทนด้านเดียว
  for (let step = 0; step < 10; step += 1) { await wait(50); expect(size() * (transform(capsule().style, 'scaleY') as number)).toBeGreaterThan(1.08); }
  one.release();
  await wait(1500);
  expect(size()).toBeCloseTo(1);
});

it('ตั้งเครื่องให้ลดการเคลื่อนไหว แถบเมนูไม่เด้ง เปิดระหว่างกดค้างก็ไม่ค้างใหญ่', async () => {
  const { settle } = await open();
  settle();
  call(item('การลา'), 'onPressIn', {});
  await wait(130);
  expect(size()).toBeGreaterThan(1.04);
  run(() => setStill(true));
  call(item('การลา'), 'onPressOut', {});
  expect(size()).toBe(1);
  call(item('การลา'), 'onPressIn', {});
  await wait(130);
  expect(size()).toBe(1);
});

it('ลากแถบเลือกไปแท็บอื่น ไอคอนใต้นิ้วเน้นตาม ปล่อยแล้วไปแท็บนั้น ไม่นับเป็นการกดซ้ำ', async () => {
  const { set, settle, onNavigate } = await open();
  settle();
  const one = finger(capsule(), 28 + 11 + 40, 780).move(80);
  expect(one.owns).toBe(true);
  expect(lit()).toEqual(['รายวิชา']);
  expect(onNavigate).not.toHaveBeenCalled();
  one.move(160);
  expect(lit()).toEqual(['การลา']);
  await wait(300);
  // แถบเลือกอยู่ใต้นิ้ว ต่างได้เท่าที่กรอบเมนูเอนตาม
  expect(Math.abs(at() - 171)).toBeLessThan(12);
  expect(transform(pill()!.style, 'scale')).toBeGreaterThan(1);
  one.release();
  expect(onNavigate.mock.calls).toEqual([['leave']]);
  // เบราว์เซอร์นับการปล่อยนิ้วเป็นการกดแท็บใต้นิ้วด้วย
  call(item('รายวิชา'), 'onPress', {});
  expect(onNavigate).toHaveBeenCalledTimes(1);
  await set({ tab: 'leave' });
  await wait(1500);
  expect(at()).toBe(171);
  expect(transform(pill()!.style, 'scale')).toBe(1);
  expect(transform(capsule().style, 'translateX')).toBeCloseTo(0);
  call(item('รายวิชา'), 'onPress', {});
  expect(onNavigate).toHaveBeenLastCalledWith('courses');
});

it('ลากแล้วกลับมาแท็บเดิม หรือมีสายเข้ากลางทาง อยู่แท็บเดิมและแถบเลือกกลับที่', async () => {
  const { settle, onNavigate } = await open();
  settle();
  finger(capsule(), 79, 780).move(100).move(10).release();
  await wait(1000);
  expect(at()).toBe(11);
  finger(capsule(), 79, 780).move(160).steal();
  expect(lit()).toEqual(['ตารางเรียน']);
  await wait(1000);
  expect(at()).toBe(11);
  expect(onNavigate).not.toHaveBeenCalled();
});

it('ลากขึ้นลงหรือยังไม่รู้ตำแหน่งครบทุกแท็บ ไม่นับเป็นการลากแถบเลือก', async () => {
  const { settle } = await open();
  place('ตารางเรียน');
  expect(finger(capsule(), 79, 780).move(120).owns).toBe(false);
  settle();
  expect(finger(capsule(), 79, 780).move(4, -60).owns).toBe(false);
});

it('เลยแท็บริมไปแล้วแถบเลือกหยุดที่ริม กรอบเมนูเอนตามแล้วดีดกลับ', async () => {
  const { settle, onNavigate } = await open({ tab: 'account' });
  settle();
  const one = finger(capsule(), 28 + 251 + 40, 780).move(70);
  await wait(300);
  expect(at()).toBe(251);
  expect(transform(capsule().style, 'translateX')).toBeGreaterThan(5);
  one.release();
  await wait(1500);
  expect(transform(capsule().style, 'translateX')).toBeCloseTo(0);
  expect(onNavigate).not.toHaveBeenCalled();
});

it('มีหน้าซ้อนทับหรือเลื่อนอ่านอยู่ เมนูล่างกดไม่ได้และโปรแกรมอ่านหน้าจอไม่อ่าน แป้นพิมพ์มาถึงแล้วเมนูขึ้น', async () => {
  const { set, bars } = await open();
  const shown = { pointerEvents: 'box-none', 'aria-hidden': false, accessibilityElementsHidden: false, importantForAccessibility: 'auto' };
  const gone = { pointerEvents: 'none', 'aria-hidden': true, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' };
  expect(floating()).toMatchObject(shown);
  await set({ covered: true });
  expect(floating()).toMatchObject(gone);
  await set({ covered: false });
  // เลื่อนหน้าลงอ่าน
  for (let step = 1; step <= 10; step += 1) { run(() => bars.follow(20, step * 20)); await wait(16); }
  await wait(600);
  expect(floating()).toMatchObject(gone);
  // ลงไปพ้นจอทั้งแถบรวมเงา
  expect(transform(floating().style, 'translateY')).toBeGreaterThan(tabBarSpace(0));
  call(item('รายวิชา'), 'onFocus', {});
  await wait(600);
  expect(floating()).toMatchObject(shown);
  expect(transform(floating().style, 'translateY')).toBeCloseTo(0);
});

it('จอกว้างเมนูอยู่ด้านข้างมีชื่อกำกับ แท็บที่เปิดถูกเลื่อนให้เห็น และไม่มีแถบเลือกลอย', async () => {
  const { set, settle, onNavigate } = await open({ wide: true, tab: 'account', top: 24, bottom: 0 });
  expect(parts<{ children: unknown }>('Text').map(one => one.children)).toEqual(names);
  settle();
  expect(pill()).toBeUndefined();
  expect(native.scrollTo).toHaveBeenLastCalledWith({ y: 292, animated: false });
  await set({ tab: 'home' });
  expect(native.scrollTo).toHaveBeenLastCalledWith({ y: 0, animated: false });
  native.scrollTo.mockClear();
  call(parts<Props>('ScrollView')[0], 'onContentSizeChange');
  expect(native.scrollTo).toHaveBeenCalledTimes(1);
  call(item('การลา'), 'onPress', {});
  expect(onNavigate).toHaveBeenLastCalledWith('leave');
});

it('Android เมนูล่างลอยพ้นปุ่มของเครื่อง', () => {
  expect(tabBarSpace(48) - tabBarSpace(0)).toBe(48);
});
