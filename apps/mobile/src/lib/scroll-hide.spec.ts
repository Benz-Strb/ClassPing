import { expect, it } from 'vitest';
import { followScroll, isFling, restingPlace, TOP, trackScroll } from './scroll-hide';

it('แถบขยับตามนิ้วทีละนิดทั้งลงและขึ้น', () => {
  expect(followScroll(0, 3, 120)).toBeCloseTo(0.025);
  expect(followScroll(0.5, -3, 120)).toBeCloseTo(0.475);
});
it('แยกเลื่อนช้ากับปัดแรง', () => {
  expect(isFling(3, 120, 16)).toBe(false);
  expect(isFling(40, 120, 16)).toBe(true);
  expect(isFling(-40, 120, 16)).toBe(true);
  // หยุดนานแล้วกระโดดทีเดียวก็นับเป็นปัดแรง
  expect(isFling(200, 120, 2000)).toBe(true);
});
it('ไม่เลยขอบเห็นเต็มหรือซ่อนหมด', () => {
  expect(followScroll(0.99, 50, 120)).toBe(1);
  expect(followScroll(0.01, -50, 120)).toBe(0);
});
it('ปล่อยกลางทางแล้วไปต่อตามทิศที่เลื่อน', () => {
  expect(restingPlace(0.4, { y: 300, down: true }, 48)).toBe(1);
  expect(restingPlace(0.05, { y: 300, down: true }, 48)).toBe(0);
  expect(restingPlace(0.8, { y: 300, down: false }, 48)).toBe(0);
  expect(restingPlace(0.97, { y: 300, down: false }, 48)).toBe(1);
});
it('อยู่บนสุดแสดงเสมอ', () => {
  expect(restingPlace(1, { y: 10, down: true }, 48)).toBe(0);
});
it('เด้งที่ขอบไม่นับเป็นการเลื่อน', () => {
  expect(trackScroll(TOP, -40, 1000)).toEqual({ y: 0, down: false });
  const end = trackScroll({ y: 900, down: true }, 1040, 1000);
  expect(trackScroll(end, 1015, 1000)).toEqual({ y: 1000, down: true });
});
