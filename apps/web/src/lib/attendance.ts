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

export function matchesCount(row: AttendanceRow, key: CountKey, sessionStatus: string): boolean {
  switch (key) {
    case 'total': return true;
    case 'joined': return row.status === 'present' || row.status === 'late' || row.status === 'pending';
    case 'review': return row.status === 'pending';
    case 'unseen': return row.status === null && !row.absentByTime;
    case 'absent': return row.status === 'absent' || (row.status === null && row.absentByTime);
    case 'out': return isOutNow(row, sessionStatus);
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
