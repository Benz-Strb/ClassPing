import type { StudentSessionStatus } from './reports.types.js';

// ขาดกับลาของคาบเรียนที่เริ่มแล้ว คาบสอบไม่นับ
// before คือวันสอบ นับเฉพาะคาบก่อนวันนั้น ขาดหลังสอบไปแล้วจึงไม่ย้อนมาตัดสิทธิ์
export function countMissed(
  sessions: Pick<StudentSessionStatus, 'kind' | 'status' | 'onDate' | 'startsAt'>[],
  now: Date,
  before?: string,
): number {
  return sessions.filter(
    (session) =>
      session.kind === 'class' &&
      (session.status === 'absent' || session.status === 'leave') &&
      new Date(session.startsAt) <= now &&
      (before === undefined || session.onDate < before),
  ).length;
}
