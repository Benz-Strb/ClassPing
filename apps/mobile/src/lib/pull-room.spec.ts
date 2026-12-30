import { describe, expect, it } from 'vitest';
import { HOLD, PULL_ROOM, pullEnd, restAt } from './pull-room';

describe('ดึงหน้าลงเพื่อรีเฟรชใน Android', () => {
  it('ดึงนิดเดียวไม่รีเฟรช', () => {
    expect(pullEnd(PULL_ROOM)).toBe(false);
    expect(pullEnd(PULL_ROOM - 40)).toBe(false);
  });
  it('ดึงลงพอแล้วปล่อยคือรีเฟรช', () => {
    expect(pullEnd(PULL_ROOM - 64)).toBe(true);
    expect(pullEnd(0)).toBe(true);
  });
  it('ไม่ได้โหลดอยู่ ไหลกลับไปที่เดิม', () => expect(restAt(30, false)).toBe(PULL_ROOM));
  it('กำลังโหลด เปิดค้างไว้ให้เห็นวงหมุน', () => expect(restAt(0, true)).toBe(PULL_ROOM - HOLD));
  it('ถึงที่แล้วไม่ต้องไหลอีก แม้จอปัดตำแหน่งเป็นพิกเซลเต็มจนไม่ลงตัว', () => {
    expect(restAt(PULL_ROOM - HOLD - 0.2, true)).toBeNull();
    expect(restAt(PULL_ROOM - 0.4, false)).toBeNull();
    expect(restAt(PULL_ROOM - HOLD, false)).toBe(PULL_ROOM);
  });
  it('เลื่อนอ่านอยู่ข้างล่าง ไม่ดึงหน้ากลับ', () => {
    expect(restAt(PULL_ROOM, true)).toBeNull();
    expect(restAt(900, false)).toBeNull();
  });
});
