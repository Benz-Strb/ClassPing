import { MONTHS_SHORT } from './attendance';
import { timeMinutes, type TimetableEntry } from './timetable-grid';
import type { StudentStudies } from './types';
import { codeKey, uploadedCourses } from './uploaded-courses';

const DAY_MS = 86_400_000;
export const WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
export const WEEKDAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

export interface AgendaItem {
  key: string;
  onDate: string;
  start: number;
  end: number;
  kind: 'class' | 'exam';
  code: string;
  name: string;
  section: string | null;
  title: string | null;
  room: string | null;
  // วิชาในระบบใช้ id ส่วนวิชาที่มาจากตารางที่อัปโหลดใช้ key ของรายวิชานั้น
  course: { id: string } | { uploaded: string };
  // ผลเช็กชื่อ at คือเวลาที่กล้องเห็น มีเฉพาะตอนมาเรียนหรือมาสาย
  result?: { status: NonNullable<StudentStudies['sessions'][number]['attendance']>['status']; at: string | null };
}

export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const addDays = (date: string, count: number) => new Date(Date.parse(`${date}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);
export const daysFrom = (from: string) => Array.from({ length: 7 }, (_, index) => addDays(from, index));
// สัปดาห์เริ่มวันอาทิตย์
export const weekOf = (date: string) => daysFrom(addDays(date, -weekdayOf(date)));
export function longDate(date: string) {
  const [, month, day] = date.split('-').map(Number);
  return `วัน${WEEKDAYS[weekdayOf(date)]}ที่ ${day} ${MONTHS[month - 1]}`;
}
export function shortDate(date: string) {
  const [, month, day] = date.split('-').map(Number);
  return `${WEEKDAYS_SHORT[weekdayOf(date)]} ${day} ${MONTHS_SHORT[month - 1]}`;
}

// month คือ YYYY-MM
export const monthTitle = (month: string) => `${MONTHS[Number(month.slice(5)) - 1]} ${Number(month.slice(0, 4)) + 543}`;
// แถวละ 7 วันเริ่มวันอาทิตย์ ช่องที่ไม่ใช่เดือนนี้เป็น null
export function monthWeeks(month: string): (string | null)[][] {
  const count = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const cells = [...Array<null>(weekdayOf(`${month}-01`)).fill(null), ...Array.from({ length: count }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`)];
  return Array.from({ length: Math.ceil(cells.length / 7) }, (_, row) => Array.from({ length: 7 }, (_, at) => cells[row * 7 + at] ?? null));
}

function resultOf({ status, firstSeenAt }: NonNullable<StudentStudies['sessions'][number]['attendance']>): AgendaItem['result'] {
  return { status, at: firstSeenAt && (status === 'present' || status === 'late') ? clock(Date.parse(firstSeenAt)) : null };
}

// คาบจริงในระบบ รวมกับวิชาที่มีแค่ในตารางที่นักศึกษาอัปโหลด เรียงตามเวลา
export function buildAgenda(studies: StudentStudies, rows: TimetableEntry[]): AgendaItem[] {
  const items: AgendaItem[] = studies.sessions.map((session) => {
    const course = studies.courses.find(({ id }) => id === session.courseId);
    return {
      key: session.id, onDate: session.onDate, start: Date.parse(session.startsAt), end: Date.parse(session.endsAt), kind: session.kind,
      code: course?.code ?? '', name: course?.name ?? '', section: course?.section ?? null, title: session.title, room: session.roomName, course: { id: session.courseId },
      ...(session.attendance && { result: resultOf(session.attendance) }),
    };
  });
  const known = items.length;
  const days = Array.from({ length: (Date.parse(studies.to) - Date.parse(studies.from)) / DAY_MS + 1 }, (_, index) => addDays(studies.from, index));
  for (const course of uploadedCourses(rows, studies.courses)) {
    for (const [index, row] of course.rows.entries()) {
      const from = timeMinutes(row.startTime);
      const to = timeMinutes(row.endTime);
      if (row.weekday === null || from === null || to === null || from >= to) continue;
      for (const onDate of days.filter((date) => weekdayOf(date) === row.weekday)) {
        const start = Date.parse(`${onDate}T${row.startTime}:00+07:00`);
        const end = Date.parse(`${onDate}T${row.endTime}:00+07:00`);
        // วิชาเดียวกันที่ระบบมีคาบอยู่แล้ว ไม่แสดงซ้ำ
        if (items.slice(0, known).some((item) => codeKey(item.code) === codeKey(course.code) && item.start < end && start < item.end)) continue;
        items.push({ key: `${course.key}${index}-${onDate}`, onDate, start, end, kind: 'class', code: course.code, name: course.name, section: course.section || null, title: null, room: row.roomName || null, course: { uploaded: course.key } });
      }
    }
  }
  return items.sort((a, b) => a.start - b.start || a.end - b.end);
}

// คาบที่กำลังเรียนอยู่มาก่อน ไม่มีก็เป็นคาบถัดไป
export const featuredItem = (items: AgendaItem[], now: number) =>
  items.find((item) => item.start <= now && now < item.end) ?? items.find((item) => item.start > now) ?? null;

// ปัดขึ้นเป็นนาที จะได้ไม่ขึ้นว่าอีก 0 นาทีทั้งที่ยังไม่ถึงเวลา
export function duration(ms: number) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  if (!hours) return `${minutes} นาที`;
  return minutes % 60 ? `${hours} ชม. ${minutes % 60} นาที` : `${hours} ชม.`;
}

export const dayOf = (at: number) => new Date(at + 7 * 3_600_000).toISOString().slice(0, 10);
export const clock = (at: number) => new Date(at + 7 * 3_600_000).toISOString().slice(11, 16);
