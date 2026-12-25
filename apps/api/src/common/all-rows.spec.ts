import { describe, expect, it } from 'vitest';
import { allRows } from './all-rows.js';

describe('allRows', () => {
  // ฐานข้อมูลตั้งเพดานต่ำกว่าที่ขอได้ ต้องไม่หยุดก่อนครบ
  it.each([[0, 1000], [1, 1000], [1000, 1000], [2001, 1000], [950, 300]])(
    'มี %i แถว เพดานหน้าละ %i ได้ครบไม่ซ้ำ',
    async (total, cap) => {
      const all = Array.from({ length: total }, (_, i) => i);
      const got = await allRows<number>(async (from, to) => ({
        data: all.slice(from, Math.min(to + 1, from + cap)),
        error: null,
      }));
      expect(got).toEqual(all);
    },
  );

  it('หน้าใดหน้าหนึ่งพัง ไม่คืนข้อมูลครึ่งเดียว', async () => {
    let calls = 0;
    await expect(
      allRows(async () => (++calls === 1 ? { data: [1], error: null } : { data: null, error: {} })),
    ).rejects.toBeDefined();
  });
});
