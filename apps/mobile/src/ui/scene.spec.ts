import { createElement, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, now, parts, setStill, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  return { ...real, View: part('View'), Animated: { ...real.Animated, View: part('Animated.View') } };
});
vi.mock('./theme', () => ({ useTheme: () => ({ workspace: { background: 'พื้น' } }) }));
const { Animated } = await import('react-native');
const { MOTION, Scene, SceneDragContext, useChange } = await import('./motion');

interface Style { opacity: unknown; backgroundColor: unknown; transform: { translateX: unknown }[] }
const flat = (style: unknown): Style => Object.assign({}, ...[style].flat(9).filter(Boolean));

// สามหน้าเรียงซ้อนกันตามลำดับ หน้าหลังวาดทับหน้าก่อนเหมือนในแอป
async function openPages(start = 0) {
  const scene = { drag: new Animated.Value(0), arrived: { current: false }, pan: new Animated.Value(0), covered: new Animated.Value(0) };
  let go = (_to: number) => {};
  function Pages() {
    const [at, setAt] = useState(start);
    go = setAt;
    const change = useChange(at, at);
    return createElement(SceneDragContext.Provider, { value: scene }, [0, 1, 2].map(key => createElement(Scene, { key, shown: at === key, change, children: null })));
  }
  await mount(() => null, {}, () => createElement(Pages));
  await wait(1000);
  const pages = () => parts<{ style: unknown; pointerEvents: string; needsOffscreenAlphaCompositing?: boolean }>('Animated.View').map(({ style, pointerEvents, needsOffscreenAlphaCompositing: whole }) => ({ ...flat(style), pointerEvents, whole })).filter(style => 'transform' in style);
  const opacity = () => pages().map(page => now(page.opacity));
  return {
    scene, opacity,
    go: async (to: number) => { go(to); await wait(0); },
    x: (at: number) => now(pages()[at].transform[0].translateX),
    touch: () => pages().map(({ pointerEvents }) => pointerEvents === 'auto'),
    // มีพื้นของตัวเอง และ Android จางทั้งหน้าเป็นแผ่นเดียว ถ้าจางทีละชิ้นแถบบนจะซีดวูบ
    solid: () => pages().every(({ backgroundColor, whole }) => backgroundColor === 'พื้น' && whole),
    // พื้นหลังแอปโผล่ให้เห็นแค่ไหน 0 คือมีหน้าบังมิด
    gap: () => opacity().reduce((left, one) => left * (1 - one), 1),
  };
}

beforeEach(() => { startClock(); setStill(false); });

it.each([[0, 1], [1, 0], [0, 2], [2, 0], [2, 1]])('เปลี่ยนจากหน้า %i ไป %i พื้นหลังไม่โผล่แม้แต่เฟรมเดียว แถบบนจึงไม่กระพริบ', async (first, second) => {
  const page = await openPages(first);
  expect([page.solid(), page.opacity()[first]]).toEqual([true, 1]);
  await page.go(second);
  const gaps = [page.gap()];
  const mix = [Math.min(page.opacity()[first], page.opacity()[second])];
  for (let at = 0; at < MOTION.change + 100; at += 16) { await wait(16); gaps.push(page.gap()); mix.push(Math.min(...[first, second].map(one => page.opacity()[one]))); }
  expect(Math.max(...gaps)).toBe(0);
  // ค่อยๆ เปลี่ยน ไม่ใช่สลับทันที
  expect(mix.some(one => one > 0.05 && one < 0.95)).toBe(true);
  expect(page.opacity()).toEqual([0, 1, 2].map(one => one === second ? 1 : 0));
});

it('หน้าใหม่กดได้ทันที หน้าเก่ากดไม่ได้แล้วถึงจะยังเห็นอยู่ และหน้าใหม่เลื่อนมาจากฝั่งที่ไป', async () => {
  const page = await openPages();
  await page.go(1);
  expect([page.touch(), page.x(0)]).toEqual([[false, true, false], 0]);
  expect(page.x(1)).toBeGreaterThan(0);
  await wait(1000);
  expect(page.x(1)).toBe(0);
  await page.go(0);
  expect(page.x(0)).toBeLessThan(0);
});

it('กดรัวๆ ก่อนหน้าเดิมเปลี่ยนเสร็จ พื้นหลังไม่โผล่ และไม่มีหน้าที่ออกมาแล้วค้างอยู่', async () => {
  for (const steps of [[1, 2], [2, 1], [2, 1, 0], [1, 0], [2, 0, 1], [1, 2, 0, 2]]) {
    startClock();
    const page = await openPages();
    const gaps: number[] = [];
    let before = 0, last = 0;
    for (const step of steps) {
      await page.go(step);
      [before, last] = [last, step];
      // เห็นได้แค่หน้าที่เพิ่งออกกับหน้าที่เข้ามา
      const others = page.opacity().filter((_, one) => one !== before && one !== last);
      expect([steps, others.every(one => one === 0)]).toEqual([steps, true]);
      for (let at = 0; at < 80; at += 16) { gaps.push(page.gap()); await wait(16); }
    }
    for (let at = 0; at < 600; at += 16) { gaps.push(page.gap()); await wait(16); }
    expect([steps, Math.max(...gaps), page.opacity()]).toEqual([steps, 0, [0, 1, 2].map(one => one === last ? 1 : 0)]);
  }
});

it('เปิดลดการเคลื่อนไหว หรือปัดมาจนถึงหน้าแล้ว เปลี่ยนทันที', async () => {
  const swiped = await openPages();
  swiped.scene.arrived.current = true;
  await swiped.go(1);
  expect([swiped.opacity(), swiped.x(1)]).toEqual([[0, 1, 0], 0]);
  startClock();
  const still = await openPages();
  setStill(true);
  await still.go(1);
  expect([still.opacity(), still.x(1)]).toEqual([[0, 1, 0], 0]);
});
