import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, parts, run, setStill, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  return { ...real, View: part('View'), Animated: { ...real.Animated, View: part('Animated.View') } };
});
vi.mock('../screens/LoginScreen', async () => ({ LoginScreen: (await import('../testing/phone')).part('LoginScreen') }));
vi.mock('./screen', () => ({ useScreenSize: () => ({ width: 400, height: 800 }) }));

const { AuthEntrance } = await import('./AuthEntrance');

const covers = () => parts('LoginScreen').length;
async function enter() {
  let ready = (_success: boolean) => {};
  await mount(() => null, {}, () => createElement(AuthEntrance, { children: onReady => { ready = onReady; return null; } }));
  return (success: boolean) => run(() => ready(success));
}

beforeEach(() => { startClock(); setStill(false); });

it('เพิ่งเข้าสู่ระบบ หน้าเข้าสู่ระบบยังอยู่ระหว่างรอ แล้วหยดน้ำพาเข้าแอป', async () => {
  const ready = await enter();
  expect(covers()).toBe(1);
  expect(parts('LoginScreen')[0]).toMatchObject({ preparing: true });
  ready(true);
  await wait(400);
  expect(covers()).toBe(1);
  await wait(5000);
  expect(covers()).toBe(0);
});
