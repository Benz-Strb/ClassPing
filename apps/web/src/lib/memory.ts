// จำข้อมูลที่โหลดแล้วไว้ในหน่วยความจำของแท็บนี้เท่านั้น ไม่เขียนลงเครื่อง รีเฟรชหน้าหรือออกจากระบบแล้วหาย
const VIEW_MS = 30 * 60 * 1000;
// ลิงก์รูปนักศึกษาอยู่ได้ 10 นาที เก็บนานกว่านี้รูปจะไม่ขึ้น
export const PHOTO_LINK_MS = 8 * 60 * 1000;
export const FRESH_MS = 30_000;
// รายงานคำนวณทั้งเทอม หนักกว่าอย่างอื่น
export const REPORT_FRESH_MS = 60_000;

interface Entry { value: unknown; at: number }
const views = new Map<string, Entry>();
const responses = new Map<string, Entry>();
const running = new Map<string, Promise<unknown>>();
// เพิ่มทุกครั้งที่ล้าง คำขอที่เริ่มก่อนล้างจะไม่ถูกเก็บ
let generation = 0;

// ข้อมูลล่าสุดที่หน้านั้นแสดงอยู่ เอาไว้ขึ้นจอทันทีตอนกลับมา
export function recall<T>(key: string, maxAge = VIEW_MS): T | null {
  const entry = views.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at <= maxAge) return entry.value as T;
  views.delete(key);
  return null;
}

export function remember(key: string, value: unknown) {
  // ค่าเดิมที่เอากลับมาแสดง อายุนับจากตอนโหลดจริง
  if (views.get(key)?.value === value) return;
  const now = Date.now();
  for (const [old, entry] of views) if (now - entry.at > VIEW_MS) views.delete(old);
  views.set(key, { value, at: now });
}

// คำตอบที่ยังใหม่ใช้ซ้ำได้ และคำขอเดียวกันที่กำลังวิ่งอยู่ใช้ร่วมกัน
export function reuse<T>(path: string, freshMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const entry = responses.get(path);
  if (entry && now - entry.at < freshMs) return Promise.resolve(entry.value as T);
  const pending = running.get(path);
  if (pending) return pending as Promise<T>;

  const started = generation;
  const request = load()
    .then((value) => {
      if (started === generation) {
        const at = Date.now();
        for (const [old, item] of responses) if (at - item.at > REPORT_FRESH_MS) responses.delete(old);
        responses.set(path, { value, at });
      }
      return value;
    })
    .finally(() => { if (running.get(path) === request) running.delete(path); });
  running.set(path, request);
  return request;
}

// มีการแก้ข้อมูล ครั้งต่อไปต้องถามเซิร์ฟเวอร์ใหม่
export function expireResponses() {
  generation += 1;
  responses.clear();
  running.clear();
}

export function forgetAll() {
  expireResponses();
  views.clear();
}
