import { describe, expect, it, vi } from 'vitest';
import { waitForLink } from './link-ready.mjs';

// ตอบตามลำดับที่กำหนด ตัวสุดท้ายใช้ซ้ำไปเรื่อย ๆ
const server = (...answers) => vi.fn(async () => (answers.length > 1 ? answers.shift() : answers[0]));

function clock() {
  let now = 0;
  return { now: () => now, sleep: async (ms) => { now += ms; } };
}

describe('รอให้ลิงก์แชร์พร้อมก่อนโชว์ QR', () => {
  it('ทุกเซิร์ฟเวอร์รู้จักลิงก์แล้ว ไปต่อได้เลย', async () => {
    const lookups = [server('found'), server('found')];
    expect(await waitForLink('a.test', { lookups, ...clock() })).toBe('ready');
    expect(lookups[0]).toHaveBeenCalledExactlyOnceWith('a.test');
  });

  it('ยังมีบางตัวไม่รู้จัก รอจนครบ', async () => {
    const slow = server('missing', 'missing', 'found');
    expect(await waitForLink('a.test', { lookups: [server('found'), slow], ...clock() })).toBe('ready');
    expect(slow).toHaveBeenCalledTimes(3);
  });

  it('บางตัวไม่ตอบ ไม่ต้องรอตัวนั้น', async () => {
    expect(await waitForLink('a.test', { lookups: [server('found'), server('silent')], ...clock() })).toBe('ready');
  });

  it('เน็ตไม่ให้ถาม DNS เอง เช็กไม่ได้ ไม่ค้างรอ', async () => {
    const silent = server('silent');
    expect(await waitForLink('a.test', { lookups: [silent], ...clock() })).toBe('unknown');
    expect(silent.mock.calls.length).toBeLessThanOrEqual(3);
    expect(await waitForLink('a.test', { lookups: [], ...clock() })).toBe('unknown');
  });

  it('รอนานเกินกำหนดก็หยุด', async () => {
    const time = clock();
    expect(await waitForLink('a.test', { lookups: [server('missing')], ...time })).toBe('late');
    expect(time.now()).toBeGreaterThanOrEqual(90_000);
    expect(time.now()).toBeLessThan(95_000);
  });
});
