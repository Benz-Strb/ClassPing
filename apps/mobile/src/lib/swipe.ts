// ปัดจากขอบจอเป็นของการย้อนกลับเสมอ การปัดเปลี่ยนวันหรือเดือนต้องเริ่มถัดเข้ามา
export const EDGE = 28;

// นิ้วโป้งปัดมักเฉียงเล็กน้อย แต่ต้องไม่แย่งการเลื่อนขึ้นลง
export const isSideways = (dx: number, dy: number) => Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.6;

// เริ่มปัดจากตรงไหนของหน้าก็ได้
export const startsBack = (dx: number, dy: number) => dx > 0 && isSideways(dx, dy);
export const startsTurn = (startX: number, width: number, dx: number, dy: number) => startX > EDGE && startX < width - EDGE && isSideways(dx, dy);

// คิดต่อจากความเร็วตอนปล่อยอีก 300 ms ว่าหน้าจะไปเลยครึ่งจอไหม สะบัดสั้นๆ จึงย้อนได้ ดึงคืนคือเปลี่ยนใจ
export const goesBack = (dx: number, vx: number, width: number) => dx + vx * 300 > width / 2;

// หยุดนิ้วค้างไว้ก่อนปล่อย ความเร็วล่าสุดใช้ไม่ได้แล้ว
export const speedAt = (vx: number, idle: number) => idle > 100 ? 0 : vx;

// 1 คืออันถัดไป (ปัดไปทางซ้าย) -1 คืออันก่อน 0 คือไม่เปลี่ยน
export function turnOf(dx: number, vx: number): -1 | 0 | 1 {
  const speed = vx * Math.sign(dx);
  if (speed < -0.2 || !(Math.abs(dx) > 56 || (Math.abs(dx) > 20 && speed > 0.4))) return 0;
  return dx < 0 ? 1 : -1;
}
