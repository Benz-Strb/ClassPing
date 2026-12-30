import { addDays } from './time.ts';

export interface AttendanceCounts {
  present: number;
  late: number;
  absent: number;
  leave: number;
  pending: number;
  total: number;
}

export interface StudentSessionStatus {
  sessionId: string;
  onDate: string;
  startsAt: string;
  endsAt: string;
  kind: 'class' | 'exam';
  title: string | null;
  status: 'present' | 'late' | 'absent' | 'leave' | 'pending' | 'unrecorded';
}

export interface StudentReport {
  studentCode: string;
  fullName: string | null;
  userId: string | null;
  counts: AttendanceCounts;
  totalSessions: number;
  attendanceRate: number;
  outOfRoomSeconds: number;
  // ขาดและลาทั้งวิชา ไม่ขึ้นกับตัวกรอง null = วิชานี้ไม่จำกัด
  missed: { count: number; max: number } | null;
  sessions: StudentSessionStatus[];
}

export interface SessionSummary {
  sessionId: string;
  onDate: string;
  startsAt: string;
  endsAt: string;
  kind: 'class' | 'exam';
  title: string | null;
  roomName: string;
  counts: AttendanceCounts;
}

export interface ReportData {
  course: { id: string; code: string; name: string; section: string | null };
  summary: {
    totalSessions: number;
    totalStudents: number;
    counts: AttendanceCounts;
    attendanceRate: number;
  };
  sessions: SessionSummary[];
  students: StudentReport[];
}

export interface ReportFilters {
  kind: 'all' | 'class' | 'exam';
  sessionId: string;
  startDate: string;
  endDate: string;
  studentCode: string;
}

export function buildReportQuery(filters: ReportFilters): string {
  const params = new URLSearchParams();
  if (filters.kind !== 'all') params.set('kind', filters.kind);
  if (filters.sessionId) params.set('sessionId', filters.sessionId);
  if (filters.startDate) params.set('startDate', filters.startDate);
  if (filters.endDate) params.set('endDate', filters.endDate);
  if (filters.studentCode.trim()) params.set('studentCode', filters.studentCode.trim());
  const query = params.toString();
  return query ? `?${query}` : '';
}

// ยังไม่มีคาบที่ตัดสินผล (ไม่นับรอตรวจ) แสดง - แทน 0%
export function formatRate(
  counts: { total: number; pending: number },
  rate: number,
): string {
  return counts.total - counts.pending > 0 ? `${rate}%` : '-';
}

// สูตรเดียวกับ API: มา สาย ลา หารด้วยรายการที่ตรวจแล้ว ยังไม่มีผลเป็น null
export function rateOf(counts: AttendanceCounts): number | null {
  const decided = counts.total - counts.pending;
  return decided > 0 ? ((counts.present + counts.late + counts.leave) / decided) * 100 : null;
}

export function sumCounts(list: AttendanceCounts[]): AttendanceCounts {
  const sum = { present: 0, late: 0, absent: 0, leave: 0, pending: 0, total: 0 };
  for (const counts of list) {
    for (const key of Object.keys(sum) as (keyof AttendanceCounts)[]) sum[key] += counts[key];
  }
  return sum;
}

export interface FrequentAbsence {
  studentCode: string;
  fullName: string | null;
  absent: number;
  // ขาดติดกันนับจากคาบล่าสุดย้อนไป
  streak: number;
}

// ขาดติดกันตั้งแต่ 2 คาบ หรือขาดรวมตั้งแต่ 3 คาบ
// ลาล่วงหน้าของคาบที่ยังไม่ถึงไม่นับว่ามาเรียนแล้ว
export function frequentAbsences(students: StudentReport[], now = Date.now()): FrequentAbsence[] {
  return students
    .map((student) => {
      const decided = student.sessions
        .filter((session) => session.status !== 'unrecorded' && session.status !== 'pending' && Date.parse(session.startsAt) <= now)
        .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
      const broken = decided.findIndex((session) => session.status !== 'absent');
      return {
        studentCode: student.studentCode,
        fullName: student.fullName,
        absent: student.counts.absent,
        streak: broken === -1 ? decided.length : broken,
      };
    })
    .filter((student) => student.streak >= 2 || student.absent >= 3)
    .sort((a, b) => b.streak - a.streak || b.absent - a.absent);
}

export interface WeekSummary {
  // วันจันทร์ของสัปดาห์
  week: string;
  sessions: number;
  counts: AttendanceCounts;
}

export function mondayOf(date: string): string {
  return addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
}

export function weeklySummary(sessions: SessionSummary[]): WeekSummary[] {
  const weeks = new Map<string, SessionSummary[]>();
  for (const session of sessions) {
    const week = mondayOf(session.onDate);
    weeks.set(week, [...(weeks.get(week) ?? []), session]);
  }
  return [...weeks]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, list]) => ({ week, sessions: list.length, counts: sumCounts(list.map((session) => session.counts)) }));
}
