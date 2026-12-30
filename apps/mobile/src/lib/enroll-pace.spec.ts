import { expect, it } from 'vitest';
import { nextShotDelay } from './enroll-pace';

it('ยืนยันบัตรไม่ผ่านซ้ำ ๆ ยังไม่เกินนาทีละ 10 ครั้ง', () => {
  for (const elapsed of [0, 800, 3000, 6000, 20_000]) {
    expect((elapsed + nextShotDelay('front', 'retake', elapsed)) * 10).toBeGreaterThan(60_000);
  }
});

it('ท่าอื่นถ่ายใหม่ได้ทันที ผ่านแล้วให้เวลาเปลี่ยนท่า โดนจำกัดแล้วรอก่อนลองต่อ', () => {
  expect(nextShotDelay('left', 'retake', 500)).toBe(0);
  expect(nextShotDelay('left', 'passed', 500)).toBe(1200);
  expect(nextShotDelay('left', 'rate-limited', 0)).toBe(10_000);
});

it('ยืนยันบัตรไม่ผ่าน เวลาที่ใช้ตรวจไปแล้วหักออกจากเวลาที่ต้องรอ', () => {
  expect([0, 3000, 6000].map(elapsed => nextShotDelay('front', 'retake', elapsed))).toEqual([6500, 3500, 1200]);
});
