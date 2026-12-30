// จำข้อมูลที่โหลดแล้วไว้ในหน่วยความจำของแอปเท่านั้น ไม่เขียนลงเครื่อง ปิดแอปหรือออกจากระบบแล้วหาย
const VIEW_MS = 30 * 60 * 1000;
export const FRESH_MS = 30_000;

interface Entry { value: unknown; at: number }
const entries = new Map<string, Entry>();
const running = new Map<string, Promise<unknown>>();
// มีการแก้ข้อมูลหลังเวลานี้ ของที่เก็บก่อนหน้าใช้แสดงได้แต่ต้องโหลดใหม่
let expired = new Set<string>();
// หน้าที่กำลังแสดงข้อมูลนี้อยู่ ใครโหลดใหม่ก็ได้ค่าใหม่พร้อมกัน
const watchers = new Map<string, Set<(value: never) => void>>();
// เพิ่มทุกครั้งที่ล้าง คำขอที่เริ่มก่อนล้างจะไม่ถูกเก็บ
let generation = 0;

// ข้อมูลล่าสุด เอาไว้ขึ้นจอทันทีตอนกลับมา ยังไม่มีคืน undefined
export function recall<T>(path: string): T | undefined {
  const entry = entries.get(path);
  return entry && Date.now() - entry.at <= VIEW_MS ? entry.value as T : undefined;
}

// คำตอบที่ยังใหม่ใช้ซ้ำได้ และคำขอเดียวกันที่กำลังวิ่งอยู่ใช้ร่วมกัน
export function reuse<T>(path: string, freshMs: number, load: () => Promise<T>): Promise<T> {
  const entry = entries.get(path);
  if (entry && !expired.has(path) && Date.now() - entry.at < freshMs) return Promise.resolve(entry.value as T);
  const pending = running.get(path);
  if (pending) return pending as Promise<T>;

  const started = generation;
  const request = load()
    .then((value) => {
      if (started === generation) {
        const at = Date.now();
        for (const [old, item] of entries) if (at - item.at > VIEW_MS) entries.delete(old);
        entries.set(path, { value, at });
        expired.delete(path);
        for (const show of watchers.get(path) ?? []) show(value as never);
      }
      return value;
    })
    .finally(() => { if (running.get(path) === request) running.delete(path); });
  running.set(path, request);
  return request;
}

export function watch<T>(path: string, show: (value: T) => void) {
  const shown = watchers.get(path) ?? new Set();
  watchers.set(path, shown.add(show));
  return () => { shown.delete(show); };
}

// มีการแก้ข้อมูล ครั้งต่อไปต้องถามเซิร์ฟเวอร์ใหม่ ไม่ระบุคือทุกอย่าง
export function expireResponses(path?: string) {
  if (path !== undefined) { expired.add(path); return; }
  generation += 1;
  expired = new Set(entries.keys());
  running.clear();
}

export function forgetAll() {
  expireResponses();
  entries.clear();
  expired.clear();
}
