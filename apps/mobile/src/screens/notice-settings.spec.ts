import { createElement, type ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { forgetAll } from '../lib/memory';
import { mount, parts, run, startClock, wait } from '../testing/phone';

type State = 'none' | 'ask' | 'on' | 'blocked';
const phone = vi.hoisted(() => ({ asked: 0, settings: 0, kept: new Map<string, string>(), broken: false }));
const server = vi.hoisted(() => ({ off: [] as string[], saved: [] as string[][], down: false }));
vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  return { ...real, View: part('View'), Animated: { ...real.Animated, View: part('Animated.View') }, Linking: { openSettings: async () => { phone.settings += 1; } } };
});
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (key: string) => { if (phone.broken) throw new Error('อ่านไม่ได้'); return phone.kept.get(key) ?? null; },
  setItem: async (key: string, value: string) => { if (phone.broken) throw new Error('เขียนไม่ได้'); phone.kept.set(key, value); },
} }));
const screen = vi.hoisted(() => (...names: string[]) => async () => {
  const { part } = await import('../testing/phone');
  return Object.fromEntries(names.map(name => [name, part(name)]));
});
vi.mock('../ui/primitives', screen('Pressable', 'ScrollView', 'Text'));
vi.mock('../ui/AppIcon', screen('AppIcon'));
vi.mock('../ui/Band', screen('Band'));
vi.mock('../ui/Skeleton', screen('Bone'));
vi.mock('../ui/StackedPage', screen('StackedPage'));
vi.mock('../ui/SwitchTrack', screen('SwitchTrack'));
vi.mock('../ui/theme', () => ({ themed: () => () => ({}), useTheme: () => ({ colors: {} }) }));
vi.mock('../lib/preferences', () => ({ useT: () => (text: string) => text }));
vi.mock('../lib/api', async () => {
  const { reuse } = await import('../lib/memory');
  return {
    apiGet: (path: string) => reuse(path, 30_000, async () => { if (server.down) throw new Error('ต่อไม่ได้'); return { off: server.off }; }),
    apiQuiet: async (_path: string, { body }: { body: string }) => { if (server.down) throw new Error('ต่อไม่ได้'); server.off = JSON.parse(body).off; server.saved.push(server.off); return { off: server.off }; },
  };
});
const { NoticeSettingsScreen } = await import('./NoticeSettingsScreen');

const ALL = 'เปิดการแจ้งเตือน';
const TOPICS = ['เช็กชื่อแล้ว', 'ผลใบลา', 'คาบเรียนเปลี่ยน', 'สอบ'];
const EVERY = ['checkin', 'leave', 'class', 'exam'];
interface Switch { accessibilityRole?: string; accessibilityLabel: string; 'aria-checked'?: boolean; disabled?: boolean; children?: ReactNode; onPress: () => void }
const switches = () => parts<Switch>('Pressable').filter(one => one.accessibilityRole === 'switch');
// สวิตช์ที่เห็นอยู่และเปิดหรือปิด
const seen = () => Object.fromEntries(switches().map(one => [one.accessibilityLabel, one['aria-checked']]));
const texts = () => parts<{ children: ReactNode }>('Text').map(one => one.children);
const press = async (label: string) => { run(() => { switches().find(one => one.accessibilityLabel === label)!.onPress(); }); await wait(700); };
const open = async (state: State, userId = 'u1') => {
  const push = { state, ask: async () => { phone.asked += 1; } };
  const page = await mount(() => null, state, () => createElement(NoticeSettingsScreen, { userId, active: true, refreshTick: 0, push, onBack: () => {} }));
  await wait(700);
  return page;
};
// ปิดแอปแล้วเปิดใหม่
const reopen = (state: State, userId?: string) => { forgetAll(); return open(state, userId); };
beforeEach(() => {
  startClock();
  forgetAll();
  Object.assign(phone, { asked: 0, settings: 0, broken: false });
  phone.kept.clear();
  Object.assign(server, { off: [], saved: [], down: false });
});

it('ปิดทั้งหมดแล้วสวิตช์แต่ละเรื่องหายไป เปิดกลับได้ค่าเดิมที่เคยเลือกไว้', async () => {
  server.off = ['exam'];
  await open('on');
  expect(seen()).toEqual({ [ALL]: true, 'เช็กชื่อแล้ว': true, 'ผลใบลา': true, 'คาบเรียนเปลี่ยน': true, 'สอบ': false });
  await press(ALL);
  expect([seen(), server.off]).toEqual([{ [ALL]: false }, EVERY]);
  await press(ALL);
  expect(seen()).toEqual({ [ALL]: true, 'เช็กชื่อแล้ว': true, 'ผลใบลา': true, 'คาบเรียนเปลี่ยน': true, 'สอบ': false });
  expect(server.saved).toEqual([EVERY, ['exam']]);
});

it('ปิดทั้งหมดแล้วปิดแอปไป เปิดใหม่ยังจำค่าเดิม อีกคนที่ใช้เครื่องเดียวกันไม่ได้ค่านั้นไปด้วย', async () => {
  server.off = ['leave', 'exam'];
  const page = await open('on');
  await press(ALL);
  await page.unmount();
  const other = await reopen('on', 'u2');
  expect(seen()).toEqual({ [ALL]: false });
  await press(ALL);
  expect(server.off).toEqual([]);
  await other.unmount();
  server.off = EVERY;
  await reopen('on');
  await press(ALL);
  expect(server.off).toEqual(['leave', 'exam']);
});

it('ไล่ปิดเองจนครบทุกเรื่อง สวิตช์ใหญ่ปิดตาม เปิดกลับได้เรื่องที่เหลืออยู่ก่อนปิด', async () => {
  await open('on');
  for (const topic of TOPICS) await press(topic);
  expect([seen(), server.off]).toEqual([{ [ALL]: false }, EVERY]);
  await press(ALL);
  expect(seen()).toEqual({ [ALL]: true, 'เช็กชื่อแล้ว': false, 'ผลใบลา': false, 'คาบเรียนเปลี่ยน': false, 'สอบ': true });
});

it.each([[null], ['พัง'], ['["checkin","leave","class","exam"]'], ['{"off":1}']])('ค่าที่จำไว้เป็น %s เปิดกลับได้ครบทุกเรื่อง', async (kept) => {
  server.off = EVERY;
  if (kept) phone.kept.set('classping-notices-off-u1', kept);
  await open('on');
  await press(ALL);
  expect([server.off, Object.keys(seen())]).toEqual([[], [ALL, ...TOPICS]]);
});

it('เครื่องอ่านหรือเก็บค่าไม่ได้ เปิดปิดในหน้าเดิมยังได้ค่าเดิม', async () => {
  phone.broken = true;
  server.off = ['class'];
  await open('on');
  await press(ALL);
  await press(ALL);
  expect(server.off).toEqual(['class']);
});

it('เครื่องยังไม่อนุญาต สวิตช์ใหญ่ปิดอยู่ กดแล้วเครื่องถาม เคยไม่อนุญาตไว้พาไปตั้งค่าของเครื่อง เรื่องที่เลือกไว้ไม่เปลี่ยน', async () => {
  server.off = ['exam'];
  const page = await open('ask');
  expect(seen()).toEqual({ [ALL]: false });
  await press(ALL);
  expect([phone.asked, phone.settings, server.saved]).toEqual([1, 0, []]);
  await page.unmount();
  await open('blocked');
  expect(seen()).toEqual({ [ALL]: false });
  await press(ALL);
  expect([phone.asked, phone.settings, server.saved]).toEqual([1, 1, []]);
});

it('ปิดทุกเรื่องไว้และเครื่องยังไม่อนุญาต กดครั้งเดียวเปิดให้ทั้งสองอย่าง', async () => {
  server.off = EVERY;
  await open('ask');
  await press(ALL);
  expect([phone.asked, server.off]).toEqual([1, []]);
});

it('เครื่องที่เด้งไม่ได้บอกว่าดูได้ที่ไหน เครื่องอื่นไม่ขึ้น', async () => {
  const note = 'เครื่องนี้ไม่มีข้อความเด้ง ดูได้ที่กระดิ่งในหน้าตารางเรียน';
  const page = await open('none');
  expect([texts().includes(note), seen()[ALL]]).toEqual([true, true]);
  await page.unmount();
  await open('on');
  expect(texts()).not.toContain(note);
});

it('บันทึกไม่ได้สวิตช์กลับที่เดิม โหลดไม่ได้กดไม่ได้จนกว่าจะลองใหม่', async () => {
  const page = await open('on');
  server.down = true;
  await press(ALL);
  expect([seen()[ALL], Object.keys(seen()).length, texts().includes('บันทึกไม่สำเร็จ ลองใหม่')]).toEqual([true, 5, true]);
  await page.unmount();
  await reopen('on');
  expect([switches().every(one => one.disabled), texts().includes('โหลดการตั้งค่าไม่สำเร็จ')]).toEqual([true, true]);
  server.down = false;
  run(() => { parts<Switch>('Pressable').find(one => one.accessibilityRole !== 'switch')!.onPress(); });
  await wait(50);
  expect([switches().some(one => one.disabled), texts().includes('โหลดการตั้งค่าไม่สำเร็จ')]).toEqual([false, false]);
});

it('ระหว่างรอค่าสวิตช์ยังกดไม่ได้ เข้ามาอีกครั้งเห็นค่าล่าสุดทันทีไม่ต้องรอซ้ำ', async () => {
  server.off = ['exam'];
  const waiting: number[] = [];
  const count = () => { waiting.push(parts('Bone').length); };
  const visit = async () => {
    const page = await mount(() => null, {}, () => createElement(NoticeSettingsScreen, { userId: 'u1', active: true, refreshTick: 0, push: { state: 'on', ask: async () => {} }, onBack: () => {} }));
    count();
    await wait(50);
    count();
    await page.unmount();
  };
  server.down = true;
  await visit();
  server.down = false;
  await visit();
  await visit();
  expect(waiting.slice(-2)).toEqual([0, 0]);
  expect(waiting[1]).toBe(5);
});
