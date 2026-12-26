import { apiGet } from './api';
import { expireResponses, recall } from './memory';
import type { Tab } from './places';
import type { LeaveRequest, StudentStudies } from './types';

export const LIVE_MS = 60_000;
// กล้องเริ่มเช็กชื่อก่อนเวลาเรียน
const OPENS_BEFORE_MS = 20 * 60_000;

// อยู่ในเวลาคาบแล้วแต่ยังไม่มีผลเช็กชื่อ
export const waitsForCheckIn = (studies: StudentStudies, now: number) => studies.sessions.some(({ startsAt, endsAt, attendance }) =>
  Date.parse(startsAt) - OPENS_BEFORE_MS <= now && now < Date.parse(endsAt) && (!attendance || attendance.status === 'pending'));

export const waitsForReview = (requests: Pick<LeaveRequest, 'status'>[]) => requests.some(({ status }) => status === 'pending');

// มีผลเช็กชื่อหรือผลตรวจใบลาใหม่ไหม ไม่มีอะไรให้รอก็ไม่ถามเซิร์ฟเวอร์
export async function hasNews(tab: Tab): Promise<boolean> {
  const leave = tab === 'leave';
  const path = leave ? '/leave-requests/mine' : '/me/studies';
  const before = recall(path);
  if (!before || tab === 'account') return false;
  if (!(leave ? waitsForReview(before as LeaveRequest[]) : waitsForCheckIn(before as StudentStudies, Date.now()))) return false;
  // ถามไม่สำเร็จก็รอรอบหน้า
  const next = await apiGet(path).catch(() => before);
  if (JSON.stringify(next) === JSON.stringify(before)) return false;
  // สถิติกับประวัติที่เพิ่งโหลดไปยังเป็นของเก่า
  expireResponses();
  return true;
}
