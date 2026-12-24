import type { AttendanceRow, SessionAttendance } from './types.ts';

// คนที่ออกไปแล้วยังไม่กลับ นับเฉพาะระหว่างคาบ
export function isOutNow(row: AttendanceRow, status: string): boolean {
  return status === 'live' && row.outOfRoom.trips.some((trip) => trip.backAt === null && !trip.brief);
}

export function countAttendance({ rows, tripReviews, session }: Pick<SessionAttendance, 'rows' | 'tripReviews'> & { session: { status: string } }) {
  const of = (status: AttendanceRow['status']) => rows.filter((row) => row.status === status).length;
  const absentByTime = rows.filter((row) => row.status === null && row.absentByTime).length;
  const pending = of('pending');
  return {
    total: rows.length,
    joined: of('present') + of('late') + pending,
    present: of('present'),
    late: of('late'),
    leave: of('leave'),
    absent: of('absent') + absentByTime,
    review: pending + tripReviews.length,
    unseen: of(null) - absentByTime,
    out: rows.filter((row) => isOutNow(row, session.status)).length,
  };
}

export type CountKey = keyof ReturnType<typeof countAttendance>;

// เคยออกนอกห้องในคาบนี้ ไม่นับที่ออกแป๊บเดียว
export function wentOut(row: AttendanceRow): boolean {
  return row.outOfRoom.trips.some((trip) => !trip.brief);
}

// reviewCodes: คนที่มีรอบออกนอกห้องรอตรวจ นับรวมในรอตรวจด้วย
export function matchesCount(row: AttendanceRow, key: CountKey, sessionStatus: string, reviewCodes: string[] = []): boolean {
  switch (key) {
    case 'total': return true;
    case 'joined': return row.status === 'present' || row.status === 'late' || row.status === 'pending';
    case 'review': return row.status === 'pending' || reviewCodes.includes(row.studentCode);
    case 'unseen': return row.status === null && !row.absentByTime;
    case 'absent': return row.status === 'absent' || (row.status === null && row.absentByTime);
    case 'out': return sessionStatus === 'live' ? isOutNow(row, sessionStatus) : wentOut(row);
    default: return row.status === key;
  }
}

// ต้องดูก่อนคนอื่น: รอตรวจ ออกแล้วยังไม่กลับ หายนาน หรือยังไม่เห็นระหว่างคาบ
export function needsAttention(row: AttendanceRow, sessionStatus: string): boolean {
  return row.status === 'pending'
    || isOutNow(row, sessionStatus)
    || row.outOfRoom.label === 'gone'
    || row.outOfRoom.label === 'gone_no_return'
    || (sessionStatus === 'live' && row.status === null && !row.absentByTime);
}

// ตัวอักษรแรกของชื่อ ข้ามคำนำหน้าและสระหน้า
export function initialOf(name: string | null): string {
  const clean = (name ?? '').trim().replace(/^(นางสาว|นาย|นาง|น\.ส\.|อ\.|อาจารย์|ดร\.|ผศ\.|รศ\.)\s*/, '').replace(/^[เแโใไ]/, '');
  return clean.charAt(0).toUpperCase();
}

export function firstNameOf(name: string | null, fallback: string): string {
  return (name ?? '').trim().replace(/^(นางสาว|นาย|นาง|น\.ส\.)\s*/, '').split(/\s+/)[0] || fallback;
}

// รายการเปลี่ยนระหว่างที่อาจารย์กำลังดูรูปอยู่ ต้องอยู่ที่คนเดิม ไม่ใช่ลำดับเดิม
// คนเดิมหายไป (ตรวจแล้ว) ไปคนถัดไปในลำดับนั้น
export function keepPlace<T extends { key: string }>(items: T[], place: { key: string; index: number }): { item: T; index: number } {
  const same = items.findIndex((item) => item.key === place.key);
  const index = same === -1 ? place.index % items.length : same;
  return { item: items[index], index };
}
