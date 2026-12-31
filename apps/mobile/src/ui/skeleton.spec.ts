import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, now, parts, setStill, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  return { ...real, View: part('View'), Animated: { ...real.Animated, View: part('Animated.View') } };
});
vi.mock('react-native-svg', () => ({ default: () => null, Defs: () => null, LinearGradient: () => null, Rect: () => null, Stop: () => null }));
const { Scene, useReducedMotion } = await import('./motion');
const { Bone, Skeleton } = await import('./Skeleton');

const shown = () => parts<{ accessibilityLabel: string; style: { opacity: unknown }[] }>('Animated.View').map(item => [item.accessibilityLabel, now(item.style[1].opacity)]);
const page = (key: string, label: string) => createElement(Skeleton, { key, label, children: null });

beforeEach(async () => { startClock(); await mount(() => useReducedMotion(), {}); setStill(false); });

it('โหลดเสร็จเร็วไม่ทันเห็นแท่งเทา นานกว่านั้นค่อยๆ ขึ้น', async () => {
  await mount(() => null, {}, () => page('a', 'คาบเรียน'));
  await wait(100);
  expect(shown()).toEqual([['คาบเรียน', 0]]);
  await wait(400);
  expect(shown()).toEqual([['คาบเรียน', 1]]);
});

it('หน้าใหม่รอข้อมูลเดียวกันต่อจากหน้าเดิม แท่งเทาอยู่ต่อเลยไม่กะพริบ รอเรื่องอื่นเริ่มใหม่ตามปกติ', async () => {
  let next = page('a', 'คาบเรียน');
  const screen = await mount(() => null, {}, () => next);
  await wait(500);
  next = page('b', 'คาบเรียน');
  await screen.update({});
  expect(shown()).toEqual([['คาบเรียน', 1]]);
  next = page('c', 'ใบลา');
  await screen.update({});
  expect(shown()).toEqual([['ใบลา', 0]]);
  next = page('d', 'คาบเรียน');
  await screen.update({});
  expect(shown()).toEqual([['คาบเรียน', 0]]);
});

it('หน้าที่เตรียมไว้ข้างหลังรอข้อมูลอยู่ แสงบนแท่งเทาไม่วิ่งให้เปลืองแรง เปิดหน้านั้นแล้วค่อยวิ่ง', async () => {
  const change = { from: 1, above: true } as const;
  let open = false;
  const screen = await mount(() => null, {}, () => createElement(Scene, { shown: open, change, children: createElement(Skeleton, { label: 'การแจ้งเตือน', children: createElement(Bone) }) }));
  await wait(1000);
  expect(vi.getTimerCount()).toBe(0);
  open = true;
  await screen.update({});
  // ในเทสต์แสงวิ่งแค่รอบเดียว ต้องดูก่อนครบรอบ
  await wait(1000);
  expect(vi.getTimerCount()).toBe(1);
  open = false;
  await screen.update({});
  await wait(500);
  expect(vi.getTimerCount()).toBe(0);
});
