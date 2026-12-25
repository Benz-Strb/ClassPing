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
