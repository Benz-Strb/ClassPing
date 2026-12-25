// ถ้าตามนิ้วแล้วแถบจะหายเร็วกว่านี้ ถือว่าปัดแรง
const SLOWEST_FRAME = 50;
const FULL_TRAVEL_MS = 300;

// away: 0 เห็นเต็ม 1 ซ่อนหมด
export interface BarScroll { y: number; down: boolean }
export const TOP: BarScroll = { y: 0, down: false };

// ตอนเด้งเลยขอบบนหรือล่างไม่นับเป็นการเลื่อน
export function trackScroll(last: BarScroll, rawY: number, max: number): BarScroll {
  const y = Math.max(0, Math.min(rawY, max));
  return { y, down: y === last.y ? last.down : y > last.y };
}

// แถบขยับตามระยะที่นิ้วเลื่อน
export const followScroll = (away: number, moved: number, travel: number) => Math.max(0, Math.min(away + moved / travel, 1));

// ปัดแรงไม่ตามนิ้ว ให้แถบไหลไปเองจนสุดแทน จะได้ไม่หายวับ
export const isFling = (moved: number, travel: number, elapsed: number) =>
  Math.abs(moved) / travel > Math.min(Math.max(elapsed, 8), SLOWEST_FRAME) / FULL_TRAVEL_MS;

// ปล่อยนิ้วตอนแถบค้างกลางทาง ไปต่อตามทิศที่เลื่อนล่าสุด
export function restingPlace(away: number, { y, down }: BarScroll, header: number): 0 | 1 {
  if (y <= header) return 0;
  return down ? (away > 0.15 ? 1 : 0) : (away < 0.9 ? 0 : 1);
}
