import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, now, parts, run, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  return { ...real, View: part('View'), Image: part('Image'), Animated: { ...real.Animated, View: part('Animated.View') } };
});
vi.mock('./screen', () => ({ useScreenSize: () => ({ width: 400, height: 800 }) }));

const { CLOCK_MS, LoginClockIntro } = await import('./LoginClockIntro');

type Look = Record<string, unknown>;
const flat = (style: unknown): Look => Object.assign({}, ...[style].flat(9).filter(Boolean) as Look[]);
const looks = () => parts<{ style: unknown }>('Animated.View').map(item => flat(item.style));
// แผ่นที่บังหน้าเข้าสู่ระบบ กับตัวนาฬิกาข้างใน
const seen = (value: unknown) => typeof value === 'number' ? value : now(value);
const cover = () => seen(looks().find(look => look.backgroundColor && look.alignItems)?.opacity);
const clock = () => seen(looks().find(look => look.transform && look.width === 160)?.opacity);
const picture = () => parts<{ onLoad: () => void; onError: () => void; fadeDuration: number }>('Image')[0];
const open = (hidden = false, reduced: boolean | null = false) => mount(() => null, {}, () => createElement(LoginClockIntro, { hidden, reduced }));

beforeEach(startClock);

it('รูปนาฬิกายังไม่มา บังหน้าเข้าสู่ระบบไว้ก่อน ไม่ให้แวบขึ้นมา และไม่เห็นเข็มลอยอยู่ลำพัง', async () => {
  await open();
  await wait(500);
  expect(cover()).toBe(1);
  expect(clock()).toBe(0);
  expect(picture().fadeDuration).toBe(0);
  run(() => picture().onLoad());
  expect(cover()).toBe(1);
  expect(clock()).toBe(1);
  await wait(CLOCK_MS + 100);
  expect(looks()).toEqual([]);
});

it('ยังไม่รู้ว่าเครื่องลดการเคลื่อนไหวไว้ไหม บังไว้แต่ยังไม่เดินเข็ม รู้ว่าลดก็ไม่เล่นเลย', async () => {
  await open(false, null);
  run(() => picture().onLoad());
  await wait(300);
  expect(cover()).toBe(1);
  await open(false, true);
  expect(looks().filter(look => look.alignItems)).toHaveLength(1);
});

it('โหลดรูปไม่ได้หรือรูปไม่มาสักที หน้าเข้าสู่ระบบต้องไม่ถูกบังค้าง', async () => {
  const first = await open();
  run(() => picture().onError());
  expect(looks()).toEqual([]);
  await first.unmount();
  await open();
  await wait(1600);
  expect(looks()).toEqual([]);
});

it('กำลังเข้าสู่ระบบหรือมีข้อความผิดพลาด ไม่บังตั้งแต่แรก', async () => {
  await open(true);
  expect(cover()).toBe(0);
});
