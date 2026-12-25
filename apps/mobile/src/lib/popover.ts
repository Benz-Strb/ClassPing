export interface Box { x: number; y: number; width: number; height: number }

const GAP = 6;
const EDGE = 8;

// อยู่ใต้กล่องที่กด ที่ไม่พอก็ขึ้นไปอยู่ข้างบน ไม่พอทั้งสองทางก็เลื่อนให้อยู่ในจอ
export function placePopover(anchor: Box, screen: { width: number; height: number; top: number; bottom: number }, panel: { content: number; minWidth?: number; maxHeight?: number }) {
  const first = screen.top + EDGE;
  const last = screen.height - screen.bottom - EDGE;
  const height = Math.min(panel.content, panel.maxHeight ?? Infinity, last - first);
  const width = Math.min(Math.max(anchor.width, panel.minWidth ?? 0), screen.width - 2 * EDGE);
  // กล่องครึ่งขวาให้ขอบขวาตรงกัน
  const wanted = anchor.x + width > screen.width - EDGE ? anchor.x + anchor.width - width : anchor.x;
  const left = Math.max(EDGE, Math.min(wanted, screen.width - EDGE - width));
  const below = anchor.y + anchor.height + GAP;
  const over = anchor.y - GAP - height;
  if (below + height <= last) return { left, width, height, top: Math.max(first, below), above: false };
  if (over >= first) return { left, width, height, top: Math.min(over, last - height), above: true };
  return { left, width, height, top: last - height, above: false };
}
