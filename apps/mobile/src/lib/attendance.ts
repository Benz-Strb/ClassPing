import type { AttendanceCounts, Missed } from "./types";

// ยังไม่มีคาบที่ตัดสินผล (ไม่นับรอตรวจ) แสดง - แทน 0%
export function formatRate(
  counts: Pick<AttendanceCounts, "total" | "pending">,
  rate: number,
): string {
  return counts.total - counts.pending > 0 ? `${rate}%` : "-";
}

// ครบพอดียังสอบได้ เกินถึงจะหมดสิทธิ์
export function missedNote({ count, max }: Missed): { text: string; tone: "danger" | "warning" | null } {
  if (count > max) return { text: "หมดสิทธิ์สอบ", tone: "danger" };
  if (count === max) return { text: "ขาดหรือลาอีกครั้งจะหมดสิทธิ์สอบ", tone: "warning" };
  return { text: `ขาดหรือลาได้อีก ${max - count} ครั้ง`, tone: null };
}

interface CourseResult { counts: AttendanceCounts; attendanceRate: number; missed?: Missed | null }

export const sameResult = (a: CourseResult, b: CourseResult) =>
  a.attendanceRate === b.attendanceRate
  && (Object.keys(a.counts) as (keyof AttendanceCounts)[]).every((key) => a.counts[key] === b.counts[key])
  && a.missed?.count === b.missed?.count && a.missed?.max === b.missed?.max;

export const MONTHS_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

// วันที่จาก API (YYYY-MM-DD ค.ศ.) แสดงเป็น พ.ศ. เช่น 7 พ.ย. 2569
export function formatBuddhistDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  return `${Number(match[3])} ${MONTHS_SHORT[Number(match[2]) - 1] ?? match[2]} ${Number(match[1]) + 543}`;
}

// วันเดียวคือ from กับ to เท่ากัน
export interface DayRange { from: string; to: string }

// แตะวันแรกได้วันเดียว แตะอีกวันได้ทั้งช่วง แตะต่อจากนั้นคือเริ่มเลือกใหม่ แตะวันเดียวซ้ำคือเลิกเลือก
export function pickDay(current: DayRange | null, day: string): DayRange | null {
  if (!current || current.from !== current.to) return { from: day, to: day };
  if (day === current.from) return null;
  return day < current.from ? { from: day, to: current.to } : { from: current.from, to: day };
}

export const inDays = (day: string, range: DayRange | null) => !range || (day >= range.from && day <= range.to);

// ส่วนที่ซ้ำกันเขียนครั้งเดียว เช่น 21–27 ธ.ค. 2569
export function formatDays({ from, to }: DayRange): string {
  const [start, end] = [formatBuddhistDate(from), formatBuddhistDate(to)];
  if (from === to) return end;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${start.split(" ")[0]}–${end}`;
  return `${from.slice(0, 4) === to.slice(0, 4) ? start.slice(0, start.lastIndexOf(" ")) : start} – ${end}`;
}

export type FilterDate = { ok: true; value: string | null } | { ok: false; message: string };

// ช่องกรองวันที่: รับ ค.ศ. หรือ พ.ศ. (ปี 2400 ขึ้นไปแปลงเป็น ค.ศ.) ส่งให้ API เป็น ค.ศ. เสมอ
export function parseFilterDate(text: string): FilterDate {
  const raw = text.trim();
  if (!raw) return { ok: true, value: null };
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  const bad = {
    ok: false as const,
    message: "วันที่ต้องเป็นรูปแบบ ปปปป-ดด-วว เช่น 2569-11-07",
  };
  if (!match) return bad;
  let year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year >= 2400) year -= 543;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return bad;
  }
  return {
    ok: true,
    value: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

// วินาทีนอกห้อง -> ข้อความ ไม่แสดงเมื่อเป็นศูนย์ (ต่ำกว่า 1 นาทีแสดงเป็น "ไม่ถึง 1 นาที")
export function formatOutOfRoom(seconds: number): string | null {
  if (!(seconds > 0)) return null;
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `นอกห้อง ${minutes} นาที` : "นอกห้อง ไม่ถึง 1 นาที";
}

export interface AttendedSession {
  sessionId: string;
  onDate: string;
  startsAt: string;
  endsAt: string;
  kind: "class" | "exam";
  title: string | null;
  roomName?: string;
  firstSeenAt?: string | null;
  imageUrl?: string | null;
  outOfRoomSeconds?: number;
  status: "present" | "late" | "absent" | "leave" | "pending" | "unrecorded";
}

export const HISTORY_STATUS: Record<AttendedSession["status"], string> = {
  present: "มาเรียน",
  late: "มาสาย",
  absent: "ขาด",
  leave: "ลา",
  pending: "รอตรวจ",
  unrecorded: "ยังไม่มีผล",
};

export interface HistoryFilter {
  status: AttendedSession["status"] | null;
  kind: AttendedSession["kind"] | null;
  days: DayRange | null;
}
export const NO_HISTORY_FILTER: HistoryFilter = { status: null, kind: null, days: null };

// API ส่งคาบทั้งเทอมมา คาบที่ยังไม่เริ่มไม่ใช่ประวัติ
export const startedSessions = (sessions: AttendedSession[], now: number) =>
  sessions.filter(({ startsAt }) => Date.parse(startsAt) <= now);

// คาบที่กำลังเรียนอยู่ ไม่มีก็คาบที่จะถึง กับสอบครั้งถัดไป
export function nextSessions(sessions: AttendedSession[], now: number): AttendedSession[] {
  const left = sessions.filter(({ endsAt }) => Date.parse(endsAt) > now).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const exam = left.find(({ kind }) => kind === 'exam');
  return left.filter((session, index) => index === 0 || session === exam);
}

// API ส่งมาจากเก่าไปใหม่ แต่หน้าจอให้คาบล่าสุดขึ้นก่อน
export const filterHistory = (sessions: AttendedSession[], filter: HistoryFilter) =>
  sessions
    .filter((session) => (!filter.status || session.status === filter.status) && (!filter.kind || session.kind === filter.kind) && inDays(session.onDate, filter.days))
    .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));

// sessions ต้องเรียงตามเวลามาแล้ว
export function byMonth(sessions: AttendedSession[]) {
  const months: { month: string; sessions: AttendedSession[] }[] = [];
  for (const session of sessions) {
    const month = session.onDate.slice(0, 7);
    if (months.at(-1)?.month !== month) months.push({ month, sessions: [] });
    months.at(-1)!.sessions.push(session);
  }
  return months;
}
