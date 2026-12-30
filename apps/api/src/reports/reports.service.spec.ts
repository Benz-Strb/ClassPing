import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../common/app-error.js';
import type { CoursesService } from '../courses/courses.service.js';
import type { AppUser } from '../users/users.service.js';
import type { CourseTrip, DoorRepo } from '../door/door.repo.js';
import { sampleSource } from '../../test/export-sample.js';
import { exportOptionsSchema } from './export-options.js';
import type { ReportsRepo } from './reports.repo.js';
import { ReportsService } from './reports.service.js';
import type {
  AttendanceFilterDto,
  AttendanceReportResponse,
} from './reports.types.js';

describe('ReportsService', () => {
  let service: ReportsService;
  let mockCourses: Partial<CoursesService>;
  let mockRepo: Partial<ReportsRepo>;
  let courseTrips: ReturnType<typeof vi.fn>;
  const mockNow = new Date('2026-10-28T12:00:00Z');

  const teacherUser: AppUser = {
    id: 'teacher-1',
    email: 'teacher@test.ac.th',
    fullName: 'อาจารย์ทดสอบ',
    role: 'teacher',
    studentId: null,
    pdpaConsentAt: null,
    identityVerifiedAt: null,
  };

  const studentUser: AppUser = {
    ...teacherUser,
    id: 'student-1',
    email: '66123456@dpu.ac.th',
    role: 'student',
    studentId: '66123456',
  };

  const studentSummary = {
    summary: {
      counts: {
        present: 2,
        late: 1,
        absent: 1,
        leave: 0,
        pending: 0,
        total: 4,
      },
      attendanceRate: 75,
    },
    courses: [
      {
        course: {
          id: 'course-1',
          code: 'CS101',
          name: 'Intro to CS',
          section: null,
        },
        counts: {
          present: 2,
          late: 1,
          absent: 1,
          leave: 0,
          pending: 0,
          total: 4,
        },
        attendanceRate: 75,
      },
    ],
  };

  const sampleReport: AttendanceReportResponse = {
    course: {
      id: 'course-1',
      code: 'CS101',
      name: 'Intro to CS',
      section: null,
    },
    filter: { kind: 'all' },
    summary: {
      totalSessions: 1,
      totalStudents: 1,
      counts: {
        present: 1,
        late: 0,
        absent: 0,
        leave: 0,
        pending: 0,
        total: 1,
      },
      attendanceRate: 100.0,
    },
    sessions: [],
    students: [],
  };

  beforeEach(() => {
    mockCourses = {
      getOwned: vi.fn().mockResolvedValue({
        id: 'course-1',
        code: 'CS101',
        name: 'Intro to CS',
      }),
    };

    mockRepo = {
      getAttendanceReport: vi.fn().mockResolvedValue(sampleReport),
      getStudentAttendanceSummary: vi.fn().mockResolvedValue(studentSummary),
    };

    courseTrips = vi.fn().mockResolvedValue([]);
    service = new ReportsService(
      mockCourses as CoursesService,
      mockRepo as ReportsRepo,
      () => mockNow,
      { courseTrips } as unknown as DoorRepo,
    );
  });

  it('ดึงสรุปการเข้าเรียนเฉพาะรหัสนักศึกษาของผู้ใช้', async () => {
    const result = await service.getStudentAttendanceSummary(studentUser);

    expect(mockRepo.getStudentAttendanceSummary).toHaveBeenCalledWith(
      '66123456',
      mockNow,
    );
    expect(result).toEqual(studentSummary);
  });

  it('ไม่ดึงสรุปเมื่อผู้ใช้ไม่มีรหัสนักศึกษา', async () => {
    await expect(
      service.getStudentAttendanceSummary({ ...studentUser, studentId: null }),
    ).rejects.toMatchObject({ status: 403, code: 'STUDENT_ONLY' });
  });

  it('รายละเอียดรายวิชาคืนเฉพาะนักศึกษาปัจจุบัน แม้ส่งรหัสคนอื่นมา', async () => {
    const own = {
      studentCode: '66123456',
      fullName: null,
      userId: null,
      totalSessions: 0,
      attendanceRate: 0,
      outOfRoomSeconds: 0,
      sessions: [],
      counts: studentSummary.summary.counts,
    };
    vi.mocked(mockRepo.getAttendanceReport!).mockResolvedValue({
      ...sampleReport,
      students: [own, { ...own, studentCode: 'other' }],
    } as unknown as AttendanceReportResponse);
    const filter: AttendanceFilterDto = {
      kind: 'exam',
      startDate: '2026-10-01',
      studentCode: 'other',
    };
    const result = await service.getStudentCourseAttendance(
      studentUser,
      'course-1',
      filter,
    );
    expect(mockRepo.getAttendanceReport).toHaveBeenCalledWith(
      'course-1',
      {
        ...filter,
        studentCode: studentUser.studentId,
      },
      mockNow,
      true,
    );
    expect(result).toEqual({ course: sampleReport.course, student: own });
  });

  it('รายละเอียดรายวิชาใช้ได้เฉพาะนักศึกษาที่มีรหัส อาจารย์หรือบัญชีไม่มีรหัสได้ 403', async () => {
    for (const who of [teacherUser, { ...teacherUser, studentId: '66123456' }, { ...studentUser, studentId: null }]) {
      await expect(service.getStudentCourseAttendance(who, 'course-1', { kind: 'all' })).rejects.toMatchObject({ status: 403, code: 'STUDENT_ONLY' });
    }
    expect(mockRepo.getAttendanceReport).not.toHaveBeenCalled();
  });

  it('ปฏิเสธรายละเอียดของวิชาที่ไม่ได้ลงทะเบียน', async () => {
    await expect(
      service.getStudentCourseAttendance(studentUser, 'course-1', {
        kind: 'all',
      }),
    ).rejects.toMatchObject({ status: 404, code: 'COURSE_NOT_FOUND' });
  });

  it('ปฏิเสธรายละเอียดเมื่อผู้ใช้ไม่มีรหัสนักศึกษา', async () => {
    await expect(
      service.getStudentCourseAttendance(teacherUser, 'course-1', {
        kind: 'all',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'STUDENT_ONLY' });
    expect(mockRepo.getAttendanceReport).not.toHaveBeenCalled();
  });

  it('ดึงรายงานสำเร็จเมื่อเป็นอาจารย์ผู้สอน', async () => {
    const filter: AttendanceFilterDto = { kind: 'all' };
    const res = await service.getAttendanceReport(
      teacherUser,
      'course-1',
      filter,
    );

    expect(mockCourses.getOwned).toHaveBeenCalledWith(teacherUser, 'course-1');
    expect(mockRepo.getAttendanceReport).toHaveBeenCalledWith(
      'course-1',
      filter,
      mockNow,
    );
    expect(res.course.code).toBe('CS101');
    expect(res.summary.attendanceRate).toBe(100.0);
  });

  it('โยน 404 เมื่อไม่พบวิชาหรือไม่มีสิทธิ์', async () => {
    vi.mocked(mockCourses.getOwned!).mockRejectedValue(
      new AppError(404, 'COURSE_NOT_FOUND', 'ไม่พบรายวิชา'),
    );

    await expect(
      service.getAttendanceReport(teacherUser, 'invalid-course', {
        kind: 'all',
      }),
    ).rejects.toMatchObject({
      status: 404,
      code: 'COURSE_NOT_FOUND',
    });
  });

  describe('ส่งออกไฟล์', () => {
    const options = exportOptionsSchema.parse({});
    let getExportSource: ReturnType<typeof vi.fn>;
    const make = (clock: () => Date) =>
      new ReportsService(mockCourses as CoursesService, { ...mockRepo, getExportSource } as unknown as ReportsRepo, clock, { courseTrips } as unknown as DoorRepo);

    beforeEach(() => {
      getExportSource = vi.fn().mockImplementation(async () => sampleSource([['present'], ['absent']]));
    });

    it('ชื่อไฟล์มีรหัสวิชาและวันที่เวลาไทย ไม่ใช่ UTC', async () => {
      // 29 ต.ค. 02:00 เวลาไทย = 28 ต.ค. 19:00 UTC
      const late = make(() => new Date('2026-10-28T19:00:00Z'));
      const files = await Promise.all((['xlsx', 'pdf', 'csv'] as const).map((format) => late.exportFile(teacherUser, 'course-1', options, format)));

      expect(files.map((file) => file.fileName)).toEqual([
        'CS101-รายงานการเข้าเรียน-2026-10-29.xlsx',
        'CS101-รายงานการเข้าเรียน-2026-10-29.pdf',
        'CS101-รายคน-2026-10-29.csv',
      ]);
      expect(files[0].body.subarray(0, 2).toString()).toBe('PK');
      expect(files[1].body.subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('ตัวอย่างใช้ข้อมูลที่เพิ่งโหลดซ้ำได้ แต่ไฟล์จริงโหลดใหม่ทุกครั้ง', async () => {
      let time = mockNow.getTime();
      const own = make(() => new Date(time));
      await Promise.all([own.previewExport(teacherUser, 'course-1', options, 'xlsx'), own.previewExport(teacherUser, 'course-1', options, 'pdf')]);
      expect(getExportSource).toHaveBeenCalledTimes(1);
      await own.exportFile(teacherUser, 'course-1', options, 'csv');
      expect(getExportSource).toHaveBeenCalledTimes(2);
      time += 30_000;
      await own.previewExport(teacherUser, 'course-1', options, 'xlsx');
      expect(getExportSource).toHaveBeenCalledTimes(3);
      expect(mockCourses.getOwned).toHaveBeenCalledTimes(4);
    });

    it('ตัวอย่างที่โหลดอยู่ในความจำยังตรวจสิทธิ์ทุกครั้ง', async () => {
      const own = make(() => mockNow);
      await own.previewExport(teacherUser, 'course-1', options, 'xlsx');
      vi.mocked(mockCourses.getOwned!).mockRejectedValue(new AppError(404, 'COURSE_NOT_FOUND', 'ไม่พบรายวิชา'));
      await expect(own.previewExport({ ...teacherUser, id: 'other' }, 'course-1', options, 'xlsx')).rejects.toMatchObject({ status: 404 });
    });

    it('ผู้ดูแลระบบไม่เห็นเหตุผลการลา แม้ขอมาตรง ๆ', async () => {
      const own = make(() => mockNow);
      const asked = exportOptionsSchema.parse({ parts: 'log', extra: 'source,reason' });
      const admin = { ...teacherUser, id: 'admin-1', role: 'admin' as const };
      const columns = async (user: typeof teacherUser) => (await own.previewExport(user, 'course-1', asked, 'xlsx')).tables[0].columns.map(({ label }) => label);
      expect(await columns(teacherUser)).toContain('เหตุผลการลา');
      expect(await columns(admin)).not.toContain('เหตุผลการลา');
      expect(await columns(admin)).toContain('ที่มาของผล');
      const read = async (user: typeof teacherUser) => (await own.exportFile(user, 'course-1', asked, 'csv')).body.toString();
      expect(await read(teacherUser)).toContain('เหตุผลการลา');
      expect(await read(admin)).not.toContain('เหตุผลการลา');
    });

    it('โหลดไม่สำเร็จแล้วลองใหม่ได้ทันที', async () => {
      const own = make(() => mockNow);
      getExportSource.mockRejectedValueOnce(new Error('ฐานข้อมูลไม่ตอบ'));
      await expect(own.previewExport(teacherUser, 'course-1', options, 'xlsx')).rejects.toThrow();
      await expect(own.previewExport(teacherUser, 'course-1', options, 'xlsx')).resolves.toMatchObject({ students: 2 });
    });
  });

  describe('เวลานอกห้อง', () => {
    const counts = { present: 1, late: 0, absent: 0, leave: 0, pending: 0, total: 1 };
    const session = (id: string, onDate: string, startsAt: string, endsAt: string) => ({
      sessionId: id,
      onDate,
      startsAt,
      endsAt,
      kind: 'class' as const,
      title: null,
      status: 'present' as const,
    });
    const student = (code: string, sessions: ReturnType<typeof session>[]) => ({
      studentCode: code,
      fullName: null,
      userId: null,
      counts,
      totalSessions: sessions.length,
      attendanceRate: 100,
      outOfRoomSeconds: 0,
      sessions,
    });
    const s1 = session('s1', '2026-10-26', '2026-10-26T02:00:00Z', '2026-10-26T05:00:00Z');
    const s2 = session('s2', '2026-10-27', '2026-10-27T02:00:00Z', '2026-10-27T05:00:00Z');
    const trip = (sessionId: string, studentCode: string, outAt: string, backAt: string | null, s = s1) =>
      ({
        sessionId,
        onDate: s.onDate,
        kind: 'class',
        startsAt: new Date(s.startsAt),
        endsAt: new Date(s.endsAt),
        lateAfterMin: null,
        absentAfterMin: null,
        outOfRoomLimitMin: null,
        studentCode,
        outAt: new Date(outAt),
        backAt: backAt ? new Date(backAt) : null,
      }) as CourseTrip;
    const reportOf = (students: ReturnType<typeof student>[]) =>
      ({
        ...sampleReport,
        sessions: [s1, s2].map((x) => ({ ...x, roomName: 'R', counts })),
        students,
      }) as unknown as AttendanceReportResponse;

    it('รวมวินาทีนอกห้องต่อคาบและต่อนักศึกษา เฉพาะส่วนที่อยู่ในคาบ', async () => {
      vi.mocked(mockRepo.getAttendanceReport!).mockResolvedValue(
        reportOf([student('66000001', [s1, s2]), student('66000002', [s1, s2])]),
      );
      courseTrips.mockResolvedValue([
        // ออกก่อนคาบเริ่ม 10 นาที กลับหลังเริ่ม 20 นาที: นับ 20 นาที
        trip('s1', '66000001', '2026-10-26T01:50:00Z', '2026-10-26T02:20:00Z'),
        trip('s1', '66000001', '2026-10-26T03:00:00Z', '2026-10-26T03:10:00Z'),
        trip('s2', '66000001', '2026-10-27T03:00:00Z', '2026-10-27T03:05:00Z', s2),
        // รอบที่เลยไปแล้วไม่อยู่ในคาบ
        trip('s1', '66000002', '2026-10-26T00:00:00Z', '2026-10-26T01:00:00Z'),
        // คาบที่ไม่อยู่ในรายงาน และนักศึกษาที่ไม่อยู่ในรายงาน
        trip('other', '66000001', '2026-10-26T03:00:00Z', '2026-10-26T04:00:00Z'),
        trip('s1', '66999999', '2026-10-26T03:00:00Z', '2026-10-26T04:00:00Z'),
      ]);

      const result = await service.getAttendanceReport(teacherUser, 'course-1', { kind: 'all' });

      expect(courseTrips).toHaveBeenCalledWith('course-1', '2026-10-26', '2026-10-27');
      const [a, b] = result.students;
      expect(a.sessions.map((x) => x.outOfRoomSeconds)).toEqual([30 * 60, 5 * 60]);
      expect(a.outOfRoomSeconds).toBe(35 * 60);
      expect(b.outOfRoomSeconds).toBe(0);
    });

    it('รอบที่ยังไม่กลับนับถึงตอนนี้ ไม่เกินหมดคาบ', async () => {
      vi.mocked(mockRepo.getAttendanceReport!).mockResolvedValue(
        reportOf([student('66000001', [s1, s2])]),
      );
      // ตอนนี้ 2026-10-28 เลยทั้งสองคาบแล้ว: นับถึงหมดคาบ 05:00
      courseTrips.mockResolvedValue([trip('s1', '66000001', '2026-10-26T04:30:00Z', null)]);

      const result = await service.getAttendanceReport(teacherUser, 'course-1', { kind: 'all' });

      expect(result.students[0].outOfRoomSeconds).toBe(30 * 60);
    });

    it('นักศึกษาเห็นเฉพาะของตัวเองต่อคาบและรวม', async () => {
      const own = student('66123456', [s1, s2]);
      vi.mocked(mockRepo.getAttendanceReport!).mockResolvedValue(
        reportOf([own, student('other', [s1, s2])]),
      );
      courseTrips.mockResolvedValue([
        trip('s1', '66123456', '2026-10-26T03:00:00Z', '2026-10-26T03:10:00Z'),
        trip('s1', 'other', '2026-10-26T03:00:00Z', '2026-10-26T04:00:00Z'),
      ]);

      const result = await service.getStudentCourseAttendance(studentUser, 'course-1', { kind: 'all' });

      expect(result.student.outOfRoomSeconds).toBe(600);
      expect(result.student.sessions[0].outOfRoomSeconds).toBe(600);
      expect(result.student.sessions[1].outOfRoomSeconds).toBe(0);
      expect(JSON.stringify(result)).not.toContain('other');
    });

    it('ไม่มีคาบหรือไม่มีนักศึกษา ไม่เรียกฐานข้อมูลรอบนอกห้อง', async () => {
      await service.getAttendanceReport(teacherUser, 'course-1', { kind: 'all' });
      expect(courseTrips).not.toHaveBeenCalled();
    });
  });
});

describe('รายงานของวิชาที่ไม่มีหรือไม่ใช่ของตัวเอง', () => {
  const teacher = { id: 't1', role: 'teacher' } as AppUser;
  const make = (getOwned: () => Promise<unknown>, repo: Partial<ReportsRepo> = {}) => new ReportsService(
    { getOwned } as unknown as CoursesService,
    { getAttendanceReport: vi.fn(async () => null), getExportSource: vi.fn(async () => null), ...repo } as unknown as ReportsRepo,
    () => new Date('2026-10-28T12:00:00Z'),
    { courseTrips: vi.fn(async () => []) } as unknown as DoorRepo,
  );
  const everyWay = (service: ReportsService) => [
    () => service.getAttendanceReport(teacher, 'c1', { kind: 'all' }),
    () => service.previewExport(teacher, 'c1', exportOptionsSchema.parse({}), 'csv'),
    () => service.exportFile(teacher, 'c1', exportOptionsSchema.parse({}), 'csv'),
  ];

  it('วิชาถูกลบระหว่างทาง บอกว่าไม่พบวิชาทุกทาง', async () => {
    for (const ask of everyWay(make(async () => ({ id: 'c1' })))) await expect(ask()).rejects.toMatchObject({ status: 404, code: 'COURSE_NOT_FOUND' });
  });

  it('ไม่ใช่วิชาของตัวเอง ได้ 404 และไม่ดึงข้อมูล ฐานข้อมูลล่มต้องไม่บอกว่าไม่มีวิชา', async () => {
    const getAttendanceReport = vi.fn(async () => null);
    for (const ask of everyWay(make(async () => { throw new AppError(404, 'NOT_YOURS', 'x'); }, { getAttendanceReport })))
      await expect(ask()).rejects.toMatchObject({ status: 404, code: 'COURSE_NOT_FOUND' });
    expect(getAttendanceReport).not.toHaveBeenCalled();
    for (const ask of everyWay(make(async () => { throw new AppError(503, 'DB_UNAVAILABLE', 'x'); }))) await expect(ask()).rejects.toMatchObject({ status: 503 });
  });
});

describe('รายชื่อหมดสิทธิ์สอบ', () => {
  const teacher = { id: 't1', role: 'teacher' } as AppUser;
  const at = (sessionId: string, onDate: string, kind: 'class' | 'exam') => ({ sessionId, onDate, kind, recorded: true, startsAt: `${onDate}T02:00:00Z`, endsAt: `${onDate}T05:00:00Z`, title: null });
  const days = [at('s1', '2026-10-06', 'class'), at('s2', '2026-10-13', 'class'), at('mid', '2026-10-20', 'exam'), at('s3', '2026-10-27', 'class'), at('final', '2026-11-24', 'exam')];
  const person = (studentCode: string, statuses: string[]) =>
    ({ studentCode, fullName: `ชื่อ ${studentCode}`, sessions: days.map((day, index) => ({ ...day, status: statuses[index] ?? 'unrecorded' })) });
  const make = (maxMissed: number | null, quiet: string[] = []) => {
    const getAttendanceReport = vi.fn(async () => ({
      sessions: days.map((day) => ({ ...day, recorded: !quiet.includes(day.sessionId) })),
      students: [
        person('66000001', ['absent', 'leave', 'present', 'present']),
        person('66000002', ['absent', 'present', 'absent', 'leave']),
        person('66000003', ['late', 'pending', 'present', 'absent']),
      ],
    }));
    const getRules = vi.fn(async () => ({ lateAfterMin: 15, absentAfterMin: null, outOfRoomLimitMin: 15, maxMissed }));
    const service = new ReportsService(
      { getRules } as unknown as CoursesService,
      { getAttendanceReport } as unknown as ReportsRepo,
      () => new Date('2026-10-28T12:00:00Z'),
      { courseTrips: vi.fn(async () => []) } as unknown as DoorRepo,
    );
    return { service, getAttendanceReport, getRules };
  };

  it('แต่ละสอบนับเฉพาะคาบก่อนวันสอบ ขาดหลังสอบกลางภาคมีผลเฉพาะสอบถัดไป', async () => {
    const { service } = make(1);
    expect(await service.getExamRights(teacher, 'c1')).toEqual({
      max: 1,
      exams: [
        { sessionId: 'mid', students: [{ studentCode: '66000001', fullName: 'ชื่อ 66000001', count: 2 }] },
        { sessionId: 'final', students: [{ studentCode: '66000001', fullName: 'ชื่อ 66000001', count: 2 }, { studentCode: '66000002', fullName: 'ชื่อ 66000002', count: 2 }] },
      ],
    });
  });

  it('ครบพอดียังมีสิทธิ์ เกินแล้วจึงหมด ตั้ง 0 คือขาดครั้งเดียวก็หมด', async () => {
    const codes = async (max: number) => (await make(max).service.getExamRights(teacher, 'c1')).exams.map((exam) => exam.students.map((student) => student.studentCode.slice(-1)).join(''));
    expect(await codes(2)).toEqual(['', '']);
    expect(await codes(0)).toEqual(['12', '123']);
  });

  it('คาบที่กล้องไม่ได้ทำงานไม่นับใบลา', async () => {
    const { exams } = await make(0, ['s2']).service.getExamRights(teacher, 'c1');
    expect(exams.map((exam) => exam.students.map(({ studentCode, count }) => [studentCode.slice(-1), count]))).toEqual([
      [['1', 1], ['2', 1]],
      [['1', 1], ['2', 2], ['3', 1]],
    ]);
  });

  it('วิชาที่ไม่จำกัดไม่ต้องโหลดรายงาน', async () => {
    const { service, getAttendanceReport } = make(null);
    expect(await service.getExamRights(teacher, 'c1')).toEqual({ max: null, exams: [] });
    expect(getAttendanceReport).not.toHaveBeenCalled();
  });

  it('ไม่ใช่วิชาของตัวเองได้ 404 และไม่โหลดรายงาน', async () => {
    const { service, getRules, getAttendanceReport } = make(1);
    getRules.mockRejectedValue(new AppError(404, 'COURSE_NOT_FOUND', 'ไม่พบวิชานี้'));
    await expect(service.getExamRights(teacher, 'c1')).rejects.toMatchObject({ status: 404 });
    expect(getAttendanceReport).not.toHaveBeenCalled();
  });

  it('วิชาถูกลบระหว่างทางบอกว่าไม่พบวิชา', async () => {
    const { service, getAttendanceReport } = make(1);
    getAttendanceReport.mockResolvedValue(null as never);
    await expect(service.getExamRights(teacher, 'c1')).rejects.toMatchObject({ status: 404, code: 'COURSE_NOT_FOUND' });
  });
});
