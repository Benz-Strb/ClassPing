import { Inject, Injectable } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { dbError } from '../common/db-error.js';
import { SUPABASE_ADMIN } from '../supabase/supabase.module.js';
import type { AttendanceStatus } from '../attendance/decide.js';
import type { CourseRules } from '../courses/courses.repo.js';
import { DEFAULT_RULES } from '../courses/courses.service.js';
import { bangkokDate } from '../sessions/plan-day.js';
import type { ExportSource } from './export-tables.js';
import { countMissed } from './missed.js';
import { attendanceRate, statusForReport } from './report-status.js';
import type {
  AttendanceCounts,
  AttendanceFilterDto,
  AttendanceReportResponse,
  CourseInfo,
  SessionSummaryReport,
  StudentAttendanceReport,
  StudentAttendanceSummaryResponse,
  StudentCourseAttendanceSummary,
  StudentSessionStatus,
} from './reports.types.js';

export interface ReportsRepo {
  getAttendanceReport(
    courseId: string,
    filter: AttendanceFilterDto,
    now: Date,
    includeImages?: boolean,
  ): Promise<AttendanceReportResponse | null>;
  // ข้อมูลทั้งวิชาสำหรับไฟล์ส่งออก มีเหตุผลการลา ใช้กับอาจารย์และผู้ดูแลเท่านั้น
  getExportSource(courseId: string, now: Date): Promise<ExportSource | null>;
  getStudentAttendanceSummary(
    studentCode: string,
    now: Date,
  ): Promise<StudentAttendanceSummaryResponse>;
}

export const REPORTS_REPO = Symbol('REPORTS_REPO');

interface RawCourse {
  id: string;
  code: string;
  name: string;
  section: string | null;
  teacher_id: string;
}

interface RawSession {
  id: string;
  course_id: string;
  on_date: string;
  starts_at: string;
  ends_at: string;
  kind: 'class' | 'exam';
  title: string | null;
  late_after_min: number | null;
  absent_after_min: number | null;
  out_of_room_limit_min: number | null;
  cancelled_at?: string | null;
  rooms: { name: string } | null;
}

interface RawEnrollment {
  student_code: string;
  added_at: string | null;
}

interface RawUser {
  id: string;
  student_id: string | null;
  full_name: string | null;
}

interface RawAttendance {
  session_id: string;
  student_id: string; // user id
  status: AttendanceStatus;
  first_seen_at: string | null;
  updated_by: string | null;
  image_path: string | null;
}

async function allRows<T>(query: {
  range(
    from: number,
    to: number,
  ): PromiseLike<{ data: unknown[] | null; error: unknown }>;
}): Promise<T[]> {
  const rows: T[] = [];
  while (true) {
    const { data, error } = await query.range(rows.length, rows.length + 999);
    if (error) throw dbError();
    if (!data?.length) return rows;
    rows.push(...(data as T[]));
  }
}

// กรองจนคาบเรียนไม่ครบทั้งวิชา
const isPartial = (filter: AttendanceFilterDto) =>
  Boolean(filter.sessionId || filter.startDate || filter.endDate) || filter.kind === 'exam';

@Injectable()
export class SupabaseReportsRepo implements ReportsRepo {
  constructor(@Inject(SUPABASE_ADMIN) private readonly db: SupabaseClient) {}

  async getStudentAttendanceSummary(
    studentCode: string,
    now: Date,
  ): Promise<StudentAttendanceSummaryResponse> {
    const enrollments = await allRows<{ course_id: string }>(
      this.db
        .from('enrollments')
        .select('course_id')
        .eq('student_code', studentCode)
        .order('course_id', { ascending: true }),
    );

    const reports = await Promise.all(
      enrollments.map((enrollment) =>
        this.getAttendanceReport(
          enrollment.course_id,
          { kind: 'all', studentCode },
          now,
        ),
      ),
    );

    const courses = reports
      .flatMap<StudentCourseAttendanceSummary>((report) => {
        const student = report?.students[0];
        return report && student
          ? [
              {
                course: report.course,
                counts: student.counts,
                attendanceRate: student.attendanceRate,
                missed: student.missed,
              },
            ]
          : [];
      })
      .sort((a, b) => a.course.code.localeCompare(b.course.code, 'th'));

    const counts = courses.reduce<AttendanceCounts>(
      (total, course) => {
        for (const status of [
          'present',
          'late',
          'absent',
          'leave',
          'pending',
        ] as const) {
          total[status] += course.counts[status];
        }
        total.total += course.counts.total;
        return total;
      },
      { present: 0, late: 0, absent: 0, leave: 0, pending: 0, total: 0 },
    );

    return {
      summary: {
        counts,
        attendanceRate: attendanceRate(counts),
      },
      courses,
    };
  }

  async getAttendanceReport(
    courseId: string,
    filter: AttendanceFilterDto,
    now: Date,
    includeImages = false,
  ): Promise<AttendanceReportResponse | null> {
    const loaded = await this.load(courseId, filter, now, includeImages);
    if (!loaded) return null;
    const { report, rules } = loaded;
    if (rules.maxMissed === null || !isPartial(filter)) return report;

    // กรองมาแค่บางคาบ จำนวนครั้งที่ขาดและลาต้องนับจากทั้งวิชา
    const whole = await this.load(courseId, { kind: 'all', studentCode: filter.studentCode }, now, false);
    const missed = new Map(whole?.report.students.map((student) => [student.studentCode, student.missed]));
    return {
      ...report,
      students: report.students.map((student) => ({ ...student, missed: missed.get(student.studentCode) ?? null })),
    };
  }

  async getExportSource(courseId: string, now: Date): Promise<ExportSource | null> {
    const loaded = await this.load(courseId, { kind: 'all' }, now, false);
    if (!loaded) return null;
    const { report, rules, attendance, codeByUser } = loaded;
    const key = (row: { session_id: string; student_id: string }) => {
      const code = codeByUser.get(row.student_id);
      return code ? `${row.session_id}|${code}` : null;
    };

    const edited = new Set<string>();
    for (const row of attendance) {
      const at = row.updated_by ? key(row) : null;
      if (at) edited.add(at);
    }

    const leaveReasons = new Map<string, string>();
    const sessionIds = report.sessions.map((session) => session.sessionId);
    for (let start = 0; start < sessionIds.length; start += 200) {
      const rows = await allRows<{ session_id: string; student_id: string; reason: string }>(
        this.db
          .from('leave_requests')
          .select('session_id, student_id, reason')
          .eq('status', 'approved')
          .in('session_id', sessionIds.slice(start, start + 200))
          .order('id', { ascending: true }),
      );
      for (const row of rows) {
        const at = key(row);
        if (at) leaveReasons.set(at, row.reason);
      }
    }
    return { report, rules, edited, leaveReasons };
  }

  // วันนี้มีสอบที่ยังไม่จบ คืนวันที่ของวันนี้ การขาดวันนี้ยังไม่ตัดสิทธิ์สอบครั้งนั้น
  // จำนวนครั้งในแอปและรายงานจะได้ตรงกับรายชื่อหมดสิทธิ์สอบของคาบสอบ
  private async examToday(
    courseId: string,
    now: Date,
    loaded: Pick<RawSession, 'kind' | 'on_date' | 'ends_at' | 'cancelled_at'>[] | null,
  ): Promise<string | undefined> {
    const today = bangkokDate(now);
    const sessions =
      loaded ??
      (await allRows<RawSession>(
        this.db
          .from('sessions')
          .select('id, kind, on_date, ends_at, cancelled_at')
          .eq('course_id', courseId)
          .eq('kind', 'exam')
          .eq('on_date', today)
          .order('id', { ascending: true }),
      ));
    return sessions.some(
      (s) => s.kind === 'exam' && s.on_date === today && !s.cancelled_at && new Date(s.ends_at) > now,
    )
      ? today
      : undefined;
  }

  private async load(
    courseId: string,
    filter: AttendanceFilterDto,
    now: Date,
    includeImages: boolean,
  ) {
    // 1. ดึงข้อมูลคอร์ส
    const { data: courseData, error: courseError } = await this.db
      .from('courses')
      .select('id, code, name, section, teacher_id')
      .eq('id', courseId)
      .maybeSingle();

    if (courseError) throw dbError();
    if (!courseData) return null;
    const course = courseData as unknown as RawCourse;

    const { data: rulesData, error: rulesError } = await this.db
      .from('attendance_rules')
      .select('late_after_min, absent_after_min, out_of_room_limit_min, max_missed')
      .eq('course_id', courseId)
      .maybeSingle();
    if (rulesError) throw dbError();
    const courseRules: CourseRules = rulesData
      ? {
          lateAfterMin: rulesData.late_after_min as number,
          absentAfterMin: rulesData.absent_after_min as number | null,
          outOfRoomLimitMin: rulesData.out_of_room_limit_min as number,
          maxMissed: rulesData.max_missed as number | null,
        }
      : DEFAULT_RULES;

    // 2. ดึง sessions ตาม filter
    let sessionQuery = this.db
      .from('sessions')
      .select(
        'id, course_id, on_date, starts_at, ends_at, kind, title, late_after_min, absent_after_min, out_of_room_limit_min, cancelled_at, rooms(name)',
      )
      .eq('course_id', courseId)
      .order('starts_at', { ascending: true })
      .order('id', { ascending: true });

    if (filter.sessionId) {
      sessionQuery = sessionQuery.eq('id', filter.sessionId);
    }
    if (filter.kind && filter.kind !== 'all') {
      sessionQuery = sessionQuery.eq('kind', filter.kind);
    }
    if (filter.startDate) {
      sessionQuery = sessionQuery.gte('on_date', filter.startDate);
    }
    if (filter.endDate) {
      sessionQuery = sessionQuery.lte('on_date', filter.endDate);
    }

    // คาบที่ถูกลบไม่นับในรายงาน
    const sessions = (await allRows<RawSession>(sessionQuery)).filter((s) => !s.cancelled_at);

    const examToday =
      courseRules.maxMissed === null || isPartial(filter)
        ? undefined
        : await this.examToday(courseId, now, filter.kind === 'class' ? null : sessions);

    // 3. ดึง enrollments (รายชื่อนักศึกษา)
    let enrollmentQuery = this.db
      .from('enrollments')
      .select('student_code, added_at')
      .eq('course_id', courseId)
      .order('student_code', { ascending: true });

    if (filter.studentCode) {
      enrollmentQuery = enrollmentQuery.eq('student_code', filter.studentCode);
    }

    const enrollments = await allRows<RawEnrollment>(enrollmentQuery);
    const studentCodes = enrollments.map((e) => e.student_code);
    const addedAtByCode = new Map(
      enrollments.map((e) => [e.student_code, e.added_at ? new Date(e.added_at) : null]),
    );

    // 4. ดึง users เพื่อ map student_id -> user account
    const usersByCode = new Map<string, RawUser>();
    if (studentCodes.length > 0) {
      for (let start = 0; start < studentCodes.length; start += 200) {
        const users = await allRows<RawUser>(
          this.db
            .from('users')
            .select('id, student_id, full_name')
            .in('student_id', studentCodes.slice(start, start + 200))
            .order('id', { ascending: true }),
        );
        for (const user of users) {
          if (user.student_id) usersByCode.set(user.student_id, user);
        }
      }
    }

    // 5. ดึง attendance ของ sessions เหล่านี้
    const sessionIds = sessions.map((s) => s.id);
    const attendanceMap = new Map<string, RawAttendance>(); // key: `${sessionId}:${userId}`
    const sessionsWithRows = new Set<string>();
    if (sessionIds.length > 0) {
      for (let start = 0; start < sessionIds.length; start += 200) {
        const attendances = await allRows<RawAttendance>(
          this.db
            .from('attendance')
            .select(
              'session_id, student_id, status, first_seen_at, updated_by, image_path',
            )
            .in('session_id', sessionIds.slice(start, start + 200))
            .order('session_id', { ascending: true })
            .order('student_id', { ascending: true }),
        );
        for (const attendance of attendances) {
          // แถวลาจากการอนุมัติไม่ได้มาจากกล้อง ไม่นับว่าคาบนี้มีข้อมูล
          if (attendance.status !== 'leave')
            sessionsWithRows.add(attendance.session_id);
          attendanceMap.set(
            `${attendance.session_id}:${attendance.student_id}`,
            attendance,
          );
        }
      }
    }

    const imageUrls = new Map<string, string>();
    const selectedUser = filter.studentCode
      ? usersByCode.get(filter.studentCode)
      : undefined;
    if (includeImages && selectedUser) {
      const paths = [
        ...new Set(
          [...attendanceMap.values()].flatMap((row) =>
            row.student_id === selectedUser.id &&
            row.image_path &&
            // แถวรอตรวจและแถวลาอาจเป็นรูปหน้าของคนอื่น ไม่ส่งให้นักศึกษา
            row.status !== 'pending' &&
            row.status !== 'leave'
              ? [row.image_path]
              : [],
          ),
        ),
      ];
      for (let start = 0; start < paths.length; start += 200) {
        const { data, error } = await this.db.storage
          .from('captures')
          .createSignedUrls(paths.slice(start, start + 200), 300);
        if (error) throw dbError();
        for (const item of data ?? []) {
          if (item.path && item.signedUrl)
            imageUrls.set(item.path, item.signedUrl);
        }
      }
    }

    // 6. ประมวลผลและสร้างรายงาน
    const sessionReports: SessionSummaryReport[] = [];
    const sessionCountsMap = new Map<string, AttendanceCounts>();
    for (const s of sessions) {
      sessionCountsMap.set(s.id, {
        present: 0,
        late: 0,
        absent: 0,
        leave: 0,
        pending: 0,
        total: 0,
      });
    }

    const overallCounts: AttendanceCounts = {
      present: 0,
      late: 0,
      absent: 0,
      leave: 0,
      pending: 0,
      total: 0,
    };

    const studentReports: StudentAttendanceReport[] = [];
    // คาบล่วงหน้ายังอยู่ในรายการ แต่ไม่นับเป็นจำนวนคาบ
    const startedSessions = sessions.filter((s) => new Date(s.starts_at) <= now).length;

    for (const code of studentCodes) {
      const user = usersByCode.get(code);
      const studentCounts: AttendanceCounts = {
        present: 0,
        late: 0,
        absent: 0,
        leave: 0,
        pending: 0,
        total: 0,
      };

      const studentSessions: StudentSessionStatus[] = [];

      for (const s of sessions) {
        const startsAt = new Date(s.starts_at);
        const sessionEndsAt = new Date(s.ends_at);
        const att = user ? attendanceMap.get(`${s.id}:${user.id}`) : undefined;
        const finalStatus = statusForReport(
          {
            kind: s.kind,
            lateAfterMin: s.late_after_min,
            absentAfterMin: s.absent_after_min,
            outOfRoomLimitMin: s.out_of_room_limit_min,
            startsAt,
            endsAt: sessionEndsAt,
          },
          courseRules,
          att ?? null,
          now,
          { addedAt: addedAtByCode.get(code), sessionHasRows: sessionsWithRows.has(s.id) },
        );

        // คาบล่วงหน้าที่อนุมัติลาไว้แล้ว ยังไม่นับจนกว่าคาบจะเริ่ม ให้ตรงกับจำนวนคาบ
        if (finalStatus !== 'unrecorded' && startsAt <= now) {
          studentCounts[finalStatus]++;
          studentCounts.total++;

          const sCounts = sessionCountsMap.get(s.id);
          if (sCounts) {
            sCounts[finalStatus]++;
            sCounts.total++;
          }

          overallCounts[finalStatus]++;
          overallCounts.total++;
        }

        studentSessions.push({
          sessionId: s.id,
          onDate: s.on_date,
          startsAt: s.starts_at,
          endsAt: s.ends_at,
          kind: s.kind,
          title: s.title,
          status: finalStatus,
          firstSeenAt:
            includeImages && (att?.status === 'pending' || att?.status === 'leave')
              ? null
              : (att?.first_seen_at ?? null),
          roomName: s.rooms?.name ?? '-',
          ...(includeImages
            ? {
                imageUrl:
                  att?.image_path &&
                  att.status !== 'pending' &&
                  att.status !== 'leave'
                    ? (imageUrls.get(att.image_path) ?? null)
                    : null,
              }
            : {}),
        });
      }

      const rate = attendanceRate(studentCounts);

      studentReports.push({
        studentCode: code,
        fullName: user?.full_name ?? null,
        userId: user?.id ?? null,
        counts: studentCounts,
        totalSessions: startedSessions,
        attendanceRate: rate,
        outOfRoomSeconds: 0,
        missed:
          courseRules.maxMissed === null
            ? null
            : { count: countMissed(studentSessions, sessionsWithRows, now, examToday), max: courseRules.maxMissed },
        sessions: studentSessions,
      });
    }

    for (const s of sessions) {
      const counts = sessionCountsMap.get(s.id) ?? {
        present: 0,
        late: 0,
        absent: 0,
        leave: 0,
        pending: 0,
        total: 0,
      };
      sessionReports.push({
        sessionId: s.id,
        onDate: s.on_date,
        startsAt: s.starts_at,
        endsAt: s.ends_at,
        kind: s.kind,
        title: s.title,
        roomName: s.rooms?.name ?? '-',
        recorded: sessionsWithRows.has(s.id),
        counts,
      });
    }

    const overallRate = attendanceRate(overallCounts);

    const courseInfo: CourseInfo = {
      id: course.id,
      code: course.code,
      name: course.name,
      section: course.section,
    };

    const report: AttendanceReportResponse = {
      course: courseInfo,
      filter,
      summary: {
        totalSessions: startedSessions,
        totalStudents: studentCodes.length,
        counts: overallCounts,
        attendanceRate: overallRate,
      },
      sessions: sessionReports,
      students: studentReports,
    };
    return {
      report,
      rules: courseRules,
      attendance: [...attendanceMap.values()],
      codeByUser: new Map([...usersByCode.values()].map((user) => [user.id, user.student_id])),
    };
  }
}
