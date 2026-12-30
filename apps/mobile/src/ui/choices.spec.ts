import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, parts, phone, pressBack, run, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  return {
    ...real,
    View: part('View'), Text: part('Text'), Pressable: part('Pressable'),
    Animated: { ...real.Animated, View: part('Animated.View'), createAnimatedComponent: <T>(component: T) => component },
  };
});
vi.mock('react-native-svg', async () => { const { part } = await import('../testing/phone'); return { default: part('Svg'), Path: part('Path') }; });
vi.mock('expo-font', () => ({ isLoaded: () => true }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaFrame: () => ({ width: 400, height: 800 }), useSafeAreaInsets: () => phone.insets }));
vi.mock('./Popover', async () => ({ Popover: (await import('../testing/phone')).part('Popover') }));
vi.mock('./AppIcon', async () => ({ AppIcon: (await import('../testing/phone')).part('AppIcon') }));
vi.mock('./TextSwap', async () => ({ TextSwap: (await import('../testing/phone')).part('TextSwap') }));
const lang = vi.hoisted(() => ({ now: 'th', set: vi.fn() }));
vi.mock('../lib/preferences', () => ({ useScheme: () => 'light', useLang: () => lang.now, setLang: lang.set, useT: () => (text: string) => text }));

const { themes } = await import('./theme');
const { SelectField } = await import('./SelectField');
const { Segmented } = await import('./Segmented');
const { DayStrip } = await import('./DayStrip');
const { LanguageMenu } = await import('./LanguageMenu');

interface Props { accessibilityRole?: string; accessibilityLabel?: string; accessibilityState?: Record<string, unknown>; onPress: () => void; disabled?: boolean; accessible?: boolean }
const pressables = (role?: string) => parts<Props>('Pressable').filter(one => !role || one.accessibilityRole === role);
const press = (one: Props) => run(() => one.onPress());
const states = (role: string) => pressables(role).map(one => one.accessibilityState);
// สีของแต่ละข้อความ ตัวที่เลือกอยู่ต้องไม่เหมือนตัวอื่น
const color = (word: string) => Object.assign({}, ...[parts<{ children: unknown; style: unknown }>('Text').find(one => one.children === word)!.style].flat(9).filter(Boolean)).color;
const show = (element: () => ReturnType<typeof createElement>) => mount(() => null, {}, element);

beforeEach(() => { startClock(); phone.os = 'android'; Object.assign(lang, { now: 'th' }); lang.set.mockClear(); });

it('ช่องเลือกรายการ บอกว่าเลือกอะไรอยู่ เลือกแล้วปิดเอง ปิดใช้ระหว่างเปิดอยู่ก็ปิดให้', async () => {
  const onChange = vi.fn();
  let disabled = false;
  const screen = await show(() => createElement(SelectField, { label: 'รายวิชา', placeholder: 'เลือกรายวิชา', value: 'b', options: [{ value: 'a', label: 'วิชา ก' }, { value: 'b', label: 'วิชา ข' }], onChange, disabled }));
  const open = () => parts<{ open: boolean }>('Popover')[0].open;
  const box = () => pressables('combobox')[0];
  expect(box().accessibilityState).toEqual({ expanded: false, disabled: false });
  press(box());
  expect([open(), box().accessibilityState!.expanded]).toEqual([true, true]);
  expect(states('radio')).toEqual([{ checked: false }, { checked: true }]);
  // ในช่องเห็นชื่อของตัวที่เลือก
  expect(parts<{ children: unknown }>('Text').filter(one => one.children === 'วิชา ข')).toHaveLength(2);
  press(pressables('radio')[0]);
  expect(onChange.mock.calls).toEqual([['a']]);
  expect(open()).toBe(false);
  press(box());
  disabled = true;
  await screen.update({});
  expect([open(), box().disabled]).toEqual([false, true]);
});

it('แถบเลือก บอกว่าเลือกอันไหนอยู่ ทั้งแบบแท็บและแบบตัวเลือก', async () => {
  const onChange = vi.fn(), items = [{ key: 'day', label: 'วัน' }, { key: 'week', label: 'สัปดาห์' }] as const;
  let role: 'tab' | 'radio' = 'tab';
  const screen = await show(() => createElement(Segmented<'day' | 'week'>, { role, items, value: 'week', onChange }));
  expect(states('tab')).toEqual([{ selected: false }, { selected: true }]);
  expect(color('สัปดาห์')).toBe(themes.light.colors.action);
  expect(color('วัน')).toBe(themes.light.colors.muted);
  press(pressables('tab')[0]);
  expect(onChange.mock.calls).toEqual([['day']]);
  role = 'radio';
  await screen.update({});
  expect(states('radio')).toEqual([{ checked: false }, { checked: true }]);
  expect(parts<Props>('View').some(one => one.accessibilityRole === 'radiogroup')).toBe(true);
});

it('แถบวัน บอกวันเต็ม จำนวนคาบ และวันที่เลือกอยู่', async () => {
  const onChange = vi.fn(), days = ['2026-12-20', '2026-12-21', '2026-12-22'];
  await show(() => createElement(DayStrip, { days, today: '2026-12-21', value: '2026-12-22', counts: new Map([['2026-12-21', 2]]), onChange }));
  expect(states('tab')).toEqual([{ selected: false }, { selected: false }, { selected: true }]);
  expect(pressables('tab').map(one => one.accessibilityLabel)).toEqual([
    expect.stringMatching(/20 ธันวาคม.*, ไม่มีคาบ$/), expect.stringMatching(/21 ธันวาคม.*, 2 คาบ$/), expect.stringMatching(/22 ธันวาคม.*, ไม่มีคาบ$/),
  ]);
  const words = parts<{ children: unknown }>('Text').map(one => one.children);
  expect(words.filter(word => word === 'วันนี้')).toHaveLength(1);
  expect(words.slice(0, 4)).toEqual(['อา.', 20, 'วันนี้', 21]);
  expect(color('อ.')).toBe(themes.light.colors.onSelected);
  expect([color('อา.'), color('วันนี้')]).toEqual([themes.light.colors.muted, themes.light.colors.action]);
  press(pressables('tab')[0]);
  expect(onChange.mock.calls).toEqual([['2026-12-20']]);
});

it('เมนูภาษา บอกภาษาที่ใช้อยู่ เลือกแล้วปิด กดข้างนอกหรือปุ่มย้อนกลับก็ปิด ระหว่างเข้าสู่ระบบเปิดไม่ได้', async () => {
  let disabled = false;
  const screen = await show(() => createElement(LanguageMenu, { reduced: false, disabled }));
  const globe = () => pressables().find(one => one.accessibilityLabel)!, expanded = () => globe().accessibilityState!.expanded;
  expect(globe().accessibilityLabel).toBe('ภาษา: ไทย');
  expect(pressables('radio')).toHaveLength(0);
  // เมนูปิดอยู่ ปุ่มย้อนกลับเป็นของหน้าอื่น
  expect(pressBack()).toBe(false);
  press(globe());
  await wait(400);
  expect(states('radio')).toEqual([{ checked: true }, { checked: false }, { checked: false }]);
  press(pressables('radio')[1]);
  expect(lang.set.mock.calls).toEqual([['en']]);
  expect(expanded()).toBe(false);
  // หุบให้เห็นก่อนแล้วค่อยหายไป ระหว่างนั้นกดไม่ได้
  expect(parts<{ pointerEvents?: string }>('Animated.View').some(one => one.pointerEvents === 'none')).toBe(true);
  expect(pressables('radio')).toHaveLength(3);
  await wait(400);
  expect(pressables('radio')).toHaveLength(0);
  press(globe());
  expect(pressBack()).toBe(true);
  expect(expanded()).toBe(false);
  press(globe());
  press(pressables().find(one => one.accessible === false)!);
  expect(expanded()).toBe(false);
  press(globe());
  disabled = true;
  await screen.update({});
  expect([expanded(), globe().disabled]).toEqual([false, true]);
});
