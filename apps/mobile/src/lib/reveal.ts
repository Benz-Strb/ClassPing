// เว้นเหนือกล่องไว้ให้เห็นชื่อช่อง และเว้นใต้กล่องไม่ให้ติดแป้นพิมพ์
const ABOVE = 48;
const BELOW = 20;

// ตำแหน่งที่ต้องเลื่อนไปให้เห็นกล่องที่กำลังพิมพ์ครบ null คือไม่ต้องเลื่อน
// box นับจากต้นเนื้อหา, top กับ bottom คือขอบของส่วนที่ไม่ถูกหัวหน้าและแป้นพิมพ์บัง นับจากขอบบนของหน้าเลื่อน
export function revealOffset(box: { y: number; height: number }, view: { offset: number; top: number; bottom: number }, following = false): number | null {
  const least = box.y + box.height + BELOW - view.bottom;
  const most = box.y - ABOVE - view.top;
  // กล่องสูงกว่าที่ว่าง ระบบพาไปหาเคอร์เซอร์เอง ยกเว้นกำลังพิมพ์ต่อท้ายให้ตามบรรทัดล่างสุด
  if (least > most) return following && least > view.offset ? least : null;
  const to = Math.max(0, Math.min(Math.max(view.offset, least), most));
  return Math.abs(to - view.offset) < 1 ? null : to;
}
