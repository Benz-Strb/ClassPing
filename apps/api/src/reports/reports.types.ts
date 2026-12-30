import { z } from 'zod';
import type { AttendanceStatus } from '../attendance/decide.js';

export const attendanceFilterSchema = z
  .object({
    sessionId: z.string().uuid().optional(),
    kind: z.enum(['all', 'class', 'exam']).default('all'),
    startDate: z.iso
      .date({ error: 'วันที่เริ่มต้นต้องเป็นรูปแบบ YYYY-MM-DD' })
      .optional(),
    endDate: z.iso
      .date({ error: 'วันที่สิ้นสุดต้องเป็นรูปแบบ YYYY-MM-DD' })
      .optional(),
    studentCode: z.string().trim().min(1).optional(),
  })
  .refine(
    (filter) =>
      !filter.startDate ||
      !filter.endDate ||
      filter.startDate <= filter.endDate,
    {
      error: 'วันที่เริ่มต้นต้องไม่อยู่หลังวันที่สิ้นสุด',
      path: ['endDate'],
    },
  );

export type AttendanceFilterDto = z.infer<typeof attendanceFilterSchema>;

export interface AttendanceCounts {
  present: number;
  late: number;
  absent: number;
  leave: number;
  pending: number;
  total: number;
}

export interface AttendanceSummary {
  totalSessions: number;
  totalStudents: number;
  counts: AttendanceCounts;
  attendanceRate: number; // ร้อยละการเข้าเรียน (present + late + leave) / (total - pending) * 100
}

export interface StudentSessionStatus {
  sessionId: string;
  onDate: string;
  startsAt: string;
  endsAt: string;
  kind: 'class' | 'exam';
  title: string | null;
  status: AttendanceStatus | 'unrecorded';
  firstSeenAt?: string | null;
  roomName?: string;
  imageUrl?: string | null;
  // วินาทีที่อยู่นอกห้องในคาบนี้ (เฉพาะรอบที่ระบุตัวแล้ว) service เติมให้
  outOfRoomSeconds?: number;
}

// ขาดและลารวมกันทั้งวิชา ไม่ขึ้นกับตัวกรอง เกิน max แล้วหมดสิทธิ์สอบ
export interface Missed {
  count: number;
  max: number;
}

export interface StudentAttendanceReport {
  studentCode: string;
  fullName: string | null;
  userId: string | null;
  counts: AttendanceCounts;
  totalSessions: number;
  attendanceRate: number;
  // รวมวินาทีนอกห้องทุกคาบที่ไม่ถูกลบในตัวกรองนี้ service เติมให้ (repo ใส่ 0)
  outOfRoomSeconds: number;
  // null = วิชานี้ไม่จำกัด
  missed: Missed | null;
  sessions: StudentSessionStatus[];
}

export interface SessionSummaryReport {
  sessionId: string;
  onDate: string;
  startsAt: string;
  endsAt: string;
  kind: 'class' | 'exam';
  title: string | null;
  roomName: string;
  // มีผลเช็กชื่อของใครสักคน ไม่ใช่มีแค่ใบลา
  recorded: boolean;
  counts: AttendanceCounts;
}

export interface CourseInfo {
  id: string;
  code: string;
  name: string;
  section: string | null;
}

export interface AttendanceReportResponse {
  course: CourseInfo;
  filter: AttendanceFilterDto;
  summary: AttendanceSummary;
  sessions: SessionSummaryReport[];
  students: StudentAttendanceReport[];
}

export interface StudentCourseAttendanceSummary {
  course: CourseInfo;
  counts: AttendanceCounts;
  attendanceRate: number;
  missed: Missed | null;
}

// คนที่หมดสิทธิ์ของแต่ละคาบสอบ max = null คือวิชานี้ไม่จำกัด
export interface ExamRights {
  max: number | null;
  exams: {
    sessionId: string;
    students: { studentCode: string; fullName: string | null; count: number }[];
  }[];
}

export interface StudentAttendanceSummaryResponse {
  summary: {
    counts: AttendanceCounts;
    attendanceRate: number;
  };
  courses: StudentCourseAttendanceSummary[];
}
