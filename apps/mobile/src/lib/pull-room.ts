// ที่ว่างเหนือเนื้อหาใน Android ใช้แทนการดึงเลยขอบบนของ iPhone
export const PULL_ROOM = 120;
// ดึงลงเกินนี้แล้วปล่อยคือรีเฟรช
export const TRIGGER = 64;
// ระหว่างโหลดเปิดค้างไว้เท่านี้ให้เห็นวงหมุน
export const HOLD = 52;

export const pullEnd = (y: number) => PULL_ROOM - y >= TRIGGER;

// หน้าควรไหลไปหยุดที่ไหน null คืออยู่ถูกที่แล้ว
export function restAt(y: number, busy: boolean): number | null {
  if (y >= PULL_ROOM) return null;
  const to = busy ? PULL_ROOM - HOLD : PULL_ROOM;
  // จอปัดตำแหน่งเป็นพิกเซลเต็ม ห่างไม่ถึง 1 คือถึงแล้ว
  return Math.abs(y - to) < 1 ? null : to;
}
