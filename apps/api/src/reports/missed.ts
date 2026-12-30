import type { StudentSessionStatus } from './reports.types.js';

// ขาดกับลาของคาบเรียนที่เริ่มแล้ว คาบสอบไม่นับ
// recorded คือคาบที่มีผลเช็กชื่อ คาบที่กล้องไม่ได้ทำงานบอกไม่ได้ว่าใครขาด จึงไม่นับคนลาด้วย
// before คือวันสอบ นับเฉพาะคาบก่อนวันนั้น ขาดหลังสอบไปแล้วจึงไม่ย้อนมาตัดสิทธิ์
export function countMissed(
  sessions: Pick<StudentSessionStatus, 'sessionId' | 'kind' | 'status' | 'onDate' | 'startsAt'>[],
  recorded: ReadonlySet<string>,
  now: Date,
  before?: string,
): number {
  return sessions.filter(
    (session) =>
      session.kind === 'class' &&
      (session.status === 'absent' || session.status === 'leave') &&
      recorded.has(session.sessionId) &&
      new Date(session.startsAt) <= now &&
      (before === undefined || session.onDate < before),
  ).length;
}
