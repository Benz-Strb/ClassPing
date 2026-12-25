// lefts คือขอบซ้ายของแต่ละแท็บเรียงจากซ้ายไปขวา ทุกแท็บกว้างเท่ากัน
// แถบเลือกอยู่กลางนิ้วเสมอ แต่ไม่หลุดขอบเมนู
export const pillLeft = (x: number, lefts: number[], width: number) =>
  Math.min(lefts[lefts.length - 1], Math.max(lefts[0], x - width / 2));

// แท็บที่อยู่ใกล้นิ้วที่สุด
export function tabUnder(x: number, lefts: number[], width: number) {
  const left = pillLeft(x, lefts, width);
  let best = 0;
  lefts.forEach((at, index) => { if (Math.abs(at - left) < Math.abs(lefts[best] - left)) best = index; });
  return best;
}

// นิ้วสั่นเล็กน้อยตอนกดยังนับเป็นการกด และลากขึ้นลงไม่เกี่ยวกับเมนู
export const isTabDrag = (dx: number, dy: number) => Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy);

// กรอบเมนูยอมขยับตามแรงลาก ยิ่งไกลยิ่งฝืน และไม่เกินระยะ limit
export const give = (distance: number, limit: number) => limit * distance / (Math.abs(distance) + 120);
