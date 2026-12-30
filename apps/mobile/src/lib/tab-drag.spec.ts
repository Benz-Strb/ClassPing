import { expect, it } from 'vitest';
import { give, isTabDrag, pillLeft, tabUnder } from './tab-drag';

const lefts = [5, 85, 165, 245];

it('แถบเลือกอยู่กลางนิ้วและไม่หลุดขอบเมนู', () => {
  expect(pillLeft(140, lefts, 80)).toBe(100);
  expect(pillLeft(-50, lefts, 80)).toBe(5);
  expect(pillLeft(900, lefts, 80)).toBe(245);
});

it('ปล่อยนิ้วแล้วได้แท็บที่อยู่ใกล้ที่สุด แม้นิ้วเลยขอบไปแล้ว', () => {
  expect([10, 84, 86, 164, 166, 300].map(x => tabUnder(x, lefts, 80))).toEqual([0, 0, 1, 1, 2, 3]);
  expect(tabUnder(-100, lefts, 80)).toBe(0);
  expect(tabUnder(1000, lefts, 80)).toBe(3);
});

it('นิ้วสั่นหรือลากขึ้นลงไม่ถือเป็นการลากเมนู', () => {
  expect(isTabDrag(5, 0)).toBe(false);
  expect(isTabDrag(10, 14)).toBe(false);
  expect(isTabDrag(-12, 4)).toBe(true);
});

it('กรอบเมนูขยับตามทางที่ลาก ยิ่งไกลยิ่งฝืนและไม่เกินระยะที่ตั้งไว้', () => {
  expect(give(0, 16)).toBe(0);
  expect(give(-80, 16)).toBe(-give(80, 16));
  expect(give(160, 16) - give(80, 16)).toBeLessThan(give(80, 16));
  expect(give(10_000, 16)).toBeLessThan(16);
});

it('ลากเกิน 8 จุดและออกข้างมากกว่าขึ้นลงจึงนับ', () => {
  expect([isTabDrag(8, 0), isTabDrag(9, 0), isTabDrag(20, 20), isTabDrag(21, 20)]).toEqual([false, true, false, true]);
});
it('นิ้วอยู่กึ่งกลางพอดี ได้แท็บซ้าย', () => {
  expect(tabUnder(85, lefts, 80)).toBe(0);
});
