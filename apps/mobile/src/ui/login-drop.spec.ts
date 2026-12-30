import { beforeEach, expect, it, vi } from 'vitest';
import { now, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => (await import('../testing/phone')).reactNative());
const { createLoginDrop, playLoginDrop } = await import('./login-drop');

beforeEach(startClock);

type Part = keyof ReturnType<typeof createLoginDrop>;
// เล่นฉากจนจบ จดค่าทุกเฟรม
async function play() {
  const drop = createLoginDrop();
  const done = vi.fn();
  playLoginDrop(drop).start(done);
  const frames: Record<Part, number>[] = [];
  for (let at = 0; at < 2400 && !done.mock.calls.length; at += 16) {
    await wait(16);
    frames.push(Object.fromEntries(Object.entries(drop).map(([name, value]) => [name, now(value)])) as Record<Part, number>);
  }
  const from = (is: (frame: Record<Part, number>) => boolean) => frames.findIndex(is);
  return { done, frames, from };
}

it('หยดน้ำแผ่เป็นหน้าแอปจนสุด ทุกส่วนจบในที่ของตัวเอง และแจ้งว่าจบ', async () => {
  const { done, frames } = await play();
  expect(done).toHaveBeenCalledWith({ finished: true });
  expect(frames.at(-1)).toEqual({ fold: 1, fall: 1, hop: 0, squash: 0, splash: 1, spread: 1, wave: 1, open: 1 });
  // นานกว่านี้คนจะรอ
  expect(frames.length * 16).toBeGreaterThan(1200);
  expect(frames.length * 16).toBeLessThan(2000);
});

it('การ์ดพับก่อน แล้วหยดตก กระเด้ง ค่อยแผ่ออก', async () => {
  const { frames, from } = await play();
  const steps = [from(at => at.fold > 0), from(at => at.fall > 0), from(at => at.splash > 0), from(at => at.hop > 0), from(at => at.spread > 0), from(at => at.wave > 0), from(at => at.open > 0)];
  expect(steps).toEqual([...steps].sort((a, b) => a - b));
  expect(new Set(steps).size).toBe(steps.length);
  // ตกถึงพื้นก่อนน้ำกระจาย ลงจากกระเด้งก่อนแผ่
  expect(frames[from(at => at.splash > 0) - 1].fall).toBe(1);
  expect(Math.max(...frames.map(at => at.hop))).toBe(1);
  expect(frames[from(at => at.spread > 0) - 1].hop).toBe(0);
});

it('หยดน้ำยืดตอนตกและแบนตอนกระทบพื้น', async () => {
  const { frames, from } = await play();
  const land = from(at => at.splash > 0);
  expect(Math.min(...frames.slice(0, land).map(at => at.squash))).toBeCloseTo(-0.6);
  expect(Math.max(...frames.slice(0, land).map(at => at.squash))).toBe(0);
  expect(Math.max(...frames.slice(land).map(at => at.squash))).toBeGreaterThan(0.8);
});
