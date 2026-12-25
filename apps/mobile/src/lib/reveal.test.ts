import { describe, expect, it } from 'vitest';
import { revealOffset } from './reveal';

const view = { offset: 0, top: 110, bottom: 500 };

describe('revealOffset', () => {
  it('เห็นครบอยู่แล้วไม่เลื่อน', () => expect(revealOffset({ y: 200, height: 52 }, view)).toBeNull());
  it('โดนแป้นพิมพ์บัง เลื่อนให้เห็นทั้งกล่อง', () => expect(revealOffset({ y: 600, height: 96 }, view)).toBe(216));
  it('บังแค่ขอบล่างก็เลื่อน', () => expect(revealOffset({ y: 440, height: 96 }, view)).toBe(56));
  it('อยู่ใต้หัวหน้า เลื่อนลงให้เห็นชื่อช่องด้วย', () => expect(revealOffset({ y: 300, height: 52 }, { ...view, offset: 400 })).toBe(142));
  it('ไม่เลื่อนเลยต้นหน้า', () => expect(revealOffset({ y: 120, height: 52 }, { ...view, offset: 90 })).toBe(0));
  it('กล่องสูงกว่าที่ว่าง ปล่อยให้ระบบพาไปหาเคอร์เซอร์', () => expect(revealOffset({ y: 300, height: 600 }, view)).toBeNull());
  it('พิมพ์ต่อท้ายกล่องที่สูงกว่าที่ว่าง ตามบรรทัดล่างสุด', () => {
    expect(revealOffset({ y: 300, height: 600 }, view, true)).toBe(420);
    expect(revealOffset({ y: 300, height: 600 }, { ...view, offset: 420 }, true)).toBeNull();
  });
});
