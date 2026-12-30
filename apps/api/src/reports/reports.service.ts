import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { CoursesService } from '../courses/courses.service.js';
import { DOOR_REPO, type DoorRepo } from '../door/door.repo.js';
import { outOfRoom } from '../door/out-of-room.js';
import type { AppUser } from '../users/users.service.js';
import { renderCsv } from './export-csv.js';
import type { ExportFormat, ExportOptions } from './export-options.js';
import { renderPdf } from './export-pdf.js';
import { toPreview, type ExportPreview } from './export-preview.js';
import { buildExport, type ExportSource } from './export-tables.js';
import { renderXlsx } from './export-xlsx.js';
import { countMissed } from './missed.js';
import { REPORTS_REPO, type ReportsRepo } from './reports.repo.js';
import type {
  AttendanceFilterDto,
  AttendanceReportResponse,
  ExamRights,
  StudentAttendanceSummaryResponse,
} from './reports.types.js';

const PREVIEW_FRESH_MS = 30_000;

// เหตุผลการลาเห็นได้เฉพาะอาจารย์ประจำวิชา เหมือนหน้าใบลา
const allowed = (user: AppUser, options: ExportOptions): ExportOptions =>
  user.role === 'teacher' ? options : { ...options, extra: options.extra?.filter((key) => key !== 'reason') };

@Injectable()
export class ReportsService {
  private readonly recent = new Map<string, { at: number; source: Promise<ExportSource> }>();

  constructor(
    private readonly courses: CoursesService,
    @Inject(REPORTS_REPO) private readonly repo: ReportsRepo,
    @Inject(CLOCK) private readonly now: Clock,
    @Inject(DOOR_REPO) private readonly door: DoorRepo,
  ) {}

  async getStudentAttendanceSummary(
    user: AppUser,
  ): Promise<StudentAttendanceSummaryResponse> {
    if (!user.studentId) {
      throw new AppError(403, 'STUDENT_ONLY', 'ข้อมูลนี้ใช้ได้เฉพาะนักศึกษา');
    }
    return this.repo.getStudentAttendanceSummary(user.studentId, this.now());
  }

  async getAttendanceReport(
    user: AppUser,
    courseId: string,
    filter: AttendanceFilterDto,
  ): Promise<AttendanceReportResponse> {
    await this.verifyAccess(user, courseId);
    const report = await this.repo.getAttendanceReport(
      courseId,
      filter,
      this.now(),
    );
    if (!report) {
      throw new AppError(404, 'COURSE_NOT_FOUND', 'ไม่พบรายวิชานี้');
    }
    return this.withOutOfRoom(courseId, report);
  }

  async getExamRights(user: AppUser, courseId: string): Promise<ExamRights> {
    const { maxMissed: max } = await this.courses.getRules(user, courseId);
    if (max === null) return { max, exams: [] };
    const now = this.now();
    const report = await this.repo.getAttendanceReport(courseId, { kind: 'all' }, now);
    if (!report) throw new AppError(404, 'COURSE_NOT_FOUND', 'ไม่พบรายวิชานี้');
    const recorded = new Set(report.sessions.filter((session) => session.recorded).map((session) => session.sessionId));
    return {
      max,
      exams: report.sessions
        .filter((session) => session.kind === 'exam')
        .map((exam) => ({
          sessionId: exam.sessionId,
          students: report.students
            .map(({ studentCode, fullName, sessions }) => ({
              studentCode,
              fullName,
              count: countMissed(sessions, recorded, now, exam.onDate),
            }))
            .filter(({ count }) => count > max),
        })),
    };
  }

  async getStudentCourseAttendance(
    user: AppUser,
    courseId: string,
    filter: AttendanceFilterDto,
  ) {
    if (user.role !== 'student' || !user.studentId) {
      throw new AppError(403, 'STUDENT_ONLY', 'ข้อมูลนี้ใช้ได้เฉพาะนักศึกษา');
    }
    const report = await this.repo.getAttendanceReport(
      courseId,
      { ...filter, studentCode: user.studentId },
      this.now(),
      true,
    );
    const student = report?.students.find(
      (row) => row.studentCode === user.studentId,
    );
    if (!report || !student) {
      throw new AppError(404, 'COURSE_NOT_FOUND', 'ไม่พบรายวิชานี้');
    }
    const withTime = await this.withOutOfRoom(courseId, {
      ...report,
      students: [student],
    });
    return { course: report.course, student: withTime.students[0] };
  }

  // เวลานอกห้องใช้ตรรกะเดียวกับหน้าเช็คชื่อ: เฉพาะรอบที่ระบุตัวแล้ว นับเฉพาะส่วนที่อยู่ในคาบ
  private async withOutOfRoom(
    courseId: string,
    report: AttendanceReportResponse,
  ): Promise<AttendanceReportResponse> {
    const dates = report.sessions.map((s) => s.onDate).sort();
    const seconds = new Map<string, number>(); // `${sessionId}|${studentCode}`
    if (report.students.length > 0 && dates.length > 0) {
      const ids = new Set(report.sessions.map((s) => s.sessionId));
      const codes = new Set(report.students.map((s) => s.studentCode));
      const groups = new Map<string, Awaited<ReturnType<DoorRepo['courseTrips']>>>();
      for (const trip of await this.door.courseTrips(courseId, dates[0], dates[dates.length - 1])) {
        if (!ids.has(trip.sessionId) || !codes.has(trip.studentCode)) continue;
        const key = `${trip.sessionId}|${trip.studentCode}`;
        groups.set(key, [...(groups.get(key) ?? []), trip]);
      }
      const now = this.now();
      for (const [key, trips] of groups) {
        const { startsAt, endsAt } = trips[0];
        seconds.set(key, outOfRoom(trips, startsAt, endsAt, 0, now).totalSeconds);
      }
    }
    return {
      ...report,
      students: report.students.map((student) => {
        const sessions = student.sessions.map((session) => ({
          ...session,
          outOfRoomSeconds: seconds.get(`${session.sessionId}|${student.studentCode}`) ?? 0,
        }));
        return {
          ...student,
          sessions,
          outOfRoomSeconds: sessions.reduce((sum, s) => sum + s.outOfRoomSeconds, 0),
        };
      }),
    };
  }

  // กดตัวกรองรัว ๆ ใช้ข้อมูลที่เพิ่งโหลด ไม่ถามฐานข้อมูลทุกครั้ง
  async previewExport(
    user: AppUser,
    courseId: string,
    options: ExportOptions,
    format: ExportFormat,
  ): Promise<ExportPreview> {
    await this.verifyAccess(user, courseId);
    const now = this.now();
    for (const [key, entry] of this.recent) if (now.getTime() - entry.at >= PREVIEW_FRESH_MS) this.recent.delete(key);
    let entry = this.recent.get(courseId);
    if (!entry) {
      entry = { at: now.getTime(), source: this.loadExport(courseId) };
      this.recent.set(courseId, entry);
      const own = entry;
      own.source.catch(() => { if (this.recent.get(courseId) === own) this.recent.delete(courseId); });
    }
    return toPreview(buildExport(await entry.source, allowed(user, options), format, now), format);
  }

  // ไฟล์จริงอ่านข้อมูลล่าสุดเสมอ
  async exportFile(
    user: AppUser,
    courseId: string,
    options: ExportOptions,
    format: ExportFormat,
  ): Promise<{ fileName: string; body: Buffer }> {
    await this.verifyAccess(user, courseId);
    const document = buildExport(await this.loadExport(courseId), allowed(user, options), format, this.now());
    const body =
      format === 'xlsx' ? await renderXlsx(document)
      : format === 'pdf' ? await renderPdf(document)
      : Buffer.from(renderCsv(document));
    return { fileName: document.fileName, body };
  }

  private async loadExport(courseId: string): Promise<ExportSource> {
    const source = await this.repo.getExportSource(courseId, this.now());
    if (!source) throw new AppError(404, 'COURSE_NOT_FOUND', 'ไม่พบรายวิชานี้');
    return { ...source, report: await this.withOutOfRoom(courseId, source.report) };
  }

  private async verifyAccess(user: AppUser, courseId: string): Promise<void> {
    try {
      await this.courses.getOwned(user, courseId);
    } catch (error) {
      if (error instanceof AppError && error.getStatus() === 404) {
        throw new AppError(404, 'COURSE_NOT_FOUND', 'ไม่พบรายวิชานี้');
      }
      throw error;
    }
  }
}
