import { beforeEach, expect, it, vi } from 'vitest';
import { mount, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => (await import('../testing/phone')).reactNative());
const { useNow } = await import('./now');

beforeEach(() => { startClock(); });

it('กลับมาที่หน้าภายใน 15 วินาทีไม่ต้องวาดใหม่ นานกว่านั้นเวลาต้องตรงทันที และเดินต่อเอง', async () => {
  let drawn = 0;
  const page = await mount((active: boolean) => { drawn += 1; return useNow(active); }, true as boolean);
  const start = Date.now();
  await page.update(false);
  await wait(10_000);
  drawn = 0;
  await page.update(true);
  expect([drawn, page.out.current]).toEqual([1, start]);
  await wait(15_000);
  expect(page.out.current).toBe(start + 25_000);
  await page.update(false);
  await wait(60_000);
  expect(page.out.current).toBe(start + 25_000);
  await page.update(true);
  expect(page.out.current).toBe(start + 85_000);
});
