import { describe, expect, it } from 'vitest';
import { placePopover } from './popover';

const screen = { width: 390, height: 844, top: 50, bottom: 34 };
const field = (y: number, x = 32, width = 326) => ({ x, y, width, height: 52 });

describe('placePopover', () => {
  it('อยู่ใต้กล่อง กว้างเท่ากล่อง', () => {
    expect(placePopover(field(200), screen, { content: 150 })).toEqual({ left: 32, width: 326, height: 150, top: 258, above: false });
  });
  it('รายการยาวสูงไม่เกินที่กำหนด', () => {
    expect(placePopover(field(200), screen, { content: 2000, maxHeight: 320 }).height).toBe(320);
  });
  it('ข้างล่างไม่พอ ขึ้นไปอยู่ข้างบน', () => {
    expect(placePopover(field(700), screen, { content: 300 })).toMatchObject({ top: 394, above: true });
  });
  it('ไม่พอทั้งสองทาง ยังอยู่ในจอครบ', () => {
    const place = placePopover(field(300), { ...screen, height: 667 }, { content: 420 });
    expect(place.top).toBe(667 - 34 - 8 - 420);
    expect(place.height).toBe(420);
  });
  it('สูงกว่าจอ ย่อให้พอดีจอ', () => {
    expect(placePopover(field(300), screen, { content: 2000 })).toMatchObject({ top: 58, height: 844 - 34 - 8 - 58 });
  });
  it('กล่องแคบชิดขวา ขยายแล้วขอบขวายังตรงกัน', () => {
    const place = placePopover(field(200, 201, 157), screen, { content: 100, minWidth: 326 });
    expect(place.left + place.width).toBe(358);
  });
  it('กล่องเลื่อนพ้นจอไปแล้ว รายการยังอยู่ในจอ', () => {
    expect(placePopover(field(-200), screen, { content: 100 }).top).toBe(58);
    expect(placePopover(field(900), screen, { content: 100 }).top).toBe(844 - 34 - 8 - 100);
  });
});
