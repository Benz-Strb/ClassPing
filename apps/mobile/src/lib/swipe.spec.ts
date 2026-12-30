import { expect, it } from 'vitest';
import { goesBack, isSideways, speedAt, startsBack, startsTurn, turnOf } from './swipe';

it('เลื่อนขึ้นลงหรือนิ้วสั่นไม่นับเป็นการปัด ปัดเฉียงเล็กน้อยยังนับ', () => {
  expect(isSideways(6, 0)).toBe(false);
  expect(isSideways(30, 28)).toBe(false);
  expect(isSideways(-40, 15)).toBe(true);
});
it('ปัดไปทางขวาคือย้อนกลับ ส่วนการเปลี่ยนวันไม่รับการปัดจากขอบจอ', () => {
  expect(startsBack(30, 4)).toBe(true);
  expect(startsBack(-30, 4)).toBe(false);
  expect(startsBack(30, 28)).toBe(false);
  expect(startsTurn(10, 393, 30, 4)).toBe(false);
  expect(startsTurn(385, 393, -30, 4)).toBe(false);
  expect(startsTurn(200, 393, -30, 4)).toBe(true);
});
it('ลากไกลพอหรือสะบัดเร็วจึงย้อนกลับ ดึงคืนไม่ย้อน', () => {
  expect(goesBack(210, 0, 393)).toBe(true);
  expect(goesBack(150, 0, 393)).toBe(false);
  expect(goesBack(40, 0.9, 393)).toBe(true);
  expect(goesBack(60, 0.1, 393)).toBe(false);
  expect(goesBack(200, -0.6, 393)).toBe(false);
  expect(goesBack(60, speedAt(2, 300), 393)).toBe(false);
});
it('ปัดซ้ายไปอันถัดไป ปัดขวาไปอันก่อน ลากนิดเดียวหรือดึงคืนอยู่ที่เดิม', () => {
  expect(turnOf(-80, 0)).toBe(1);
  expect(turnOf(80, 0)).toBe(-1);
  expect(turnOf(-30, -0.8)).toBe(1);
  expect(turnOf(-30, 0)).toBe(0);
  expect(turnOf(-90, 0.6)).toBe(0);
});

it('ปัดเฉียงได้ไม่เกินที่กำหนด และเริ่มนับเมื่อเกิน 10 จุด', () => {
  expect([isSideways(10, 0), isSideways(11, 0)]).toEqual([false, true]);
  expect([isSideways(32, 20), isSideways(33, 20)]).toEqual([false, true]);
});
it('ปัดเปลี่ยนเดือนเริ่มได้ถัดจากขอบ 28 จุด', () => {
  expect([28, 29, 364, 365].map(x => startsTurn(x, 393, 30, 0))).toEqual([false, true, true, false]);
});
it('หยุดนิ้วไม่เกิน 100 ms ยังนับความเร็ว', () => {
  expect([speedAt(2, 100), speedAt(2, 101)]).toEqual([2, 0]);
  expect([goesBack(200, 0, 400), goesBack(201, 0, 400)]).toEqual([false, true]);
});
it('เปลี่ยนเดือนเมื่อลากเกิน 56 จุด หรือสะบัดเกิน 20 จุด', () => {
  expect([turnOf(56, 0), turnOf(57, 0), turnOf(20, 0.9), turnOf(21, 0.9), turnOf(21, 0.4), turnOf(21, 0.41)]).toEqual([0, -1, 0, -1, 0, -1]);
  expect([turnOf(90, -0.2), turnOf(90, -0.21)]).toEqual([-1, 0]);
});
