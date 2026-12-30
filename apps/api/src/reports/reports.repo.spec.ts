import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseReportsRepo } from './reports.repo.js';
import { dbFails, fakeDb, page } from '../../test/fixtures/fake-db.js';
import type { AttendanceFilterDto } from './reports.types.js';

describe('SupabaseReportsRepo', () => {
  it.each(['present', 'late', 'absent', 'leave', 'pending'] as const)(
    'กรองและนับ %s โดยเซ็นเฉพาะภาพของนักศึกษาที่เลือก',
    async (status) => {
      const rows: Record<string, Record<string, unknown>[]> = {
        courses: [
          { id: 'course-1', code: 'CS101', name: 'ทดสอบ', section: null },
        ],
        attendance_rules: [],
        enrollments: [
          { course_id: 'course-1', student_code: '66000001' },
          { course_id: 'course-1', student_code: '66000002' },
        ],
        users: [
          { id: 'user-1', student_id: '66000001' },
          { id: 'user-2', student_id: '66000002' },
        ],
        sessions: [
          {
            id: 'exam',
            course_id: 'course-1',
            on_date: '2026-11-01',
            kind: 'exam',
            starts_at: '2026-11-01T02:00:00Z',
            ends_at: '2026-11-01T05:00:00Z',
            late_after_min: 5,
            absent_after_min: null,
            out_of_room_limit_min: null,
          },
          {
            id: 'class',
            course_id: 'course-1',
            on_date: '2026-11-01',
            kind: 'class',
          },
          {
            id: 'old',
            course_id: 'course-1',
            on_date: '2026-10-31',
            kind: 'exam',
          },
          {
            id: 'future',
            course_id: 'course-1',
            on_date: '2026-11-02',
            kind: 'exam',
          },
          {
            id: 'other',
            course_id: 'course-2',
            on_date: '2026-11-01',
            kind: 'exam',
          },
        ],
        attendance: [
          {
            session_id: 'exam',
            student_id: 'user-1',
            status,
            first_seen_at:
              status === 'late'
                  ? '2026-11-01T02:10:00Z'
                  : status === 'absent'
                    ? '2026-11-01T05:01:00Z'
                    : '2026-11-01T02:01:00Z',
            image_path: 'own.jpg',
            updated_by: null,
          },
          {
            session_id: 'exam',
            student_id: 'user-2',
            status: 'present',
            image_path: 'other.jpg',
          },
        ],
      };
      const signedPaths: string[][] = [];
      const db = {
        from: (table: string) => {
          let data = rows[table];
          const query = {
            select: () => query,
            order: () => query,
            eq: (key: string, value: unknown) => {
              data = data.filter((row) => row[key] === value);
              return query;
            },
            gte: (key: string, value: string) => {
              data = data.filter((row) => String(row[key]) >= value);
              return query;
            },
            lte: (key: string, value: string) => {
              data = data.filter((row) => String(row[key]) <= value);
              return query;
            },
            in: (key: string, values: unknown[]) => {
              data = data.filter((row) => values.includes(row[key]));
              return query;
            },
            maybeSingle: async () => ({ data: data[0] ?? null, error: null }),
            range: async (from: number, to: number) => ({
              data: data.slice(from, to + 1),
              error: null,
            }),
          };
          return query;
        },
        storage: {
          from: () => ({
            createSignedUrls: async (paths: string[]) => {
              signedPaths.push(paths);
              return {
                data: paths.map((path) => ({
                  path,
                  signedUrl: `https://storage.test/${path}`,
                })),
                error: null,
              };
            },
          }),
        },
      };
      const report = await new SupabaseReportsRepo(
        db as unknown as SupabaseClient,
      ).getAttendanceReport(
        'course-1',
        {
          kind: 'exam',
          startDate: '2026-11-01',
          endDate: '2026-11-01',
          studentCode: '66000001',
        },
        new Date('2026-11-01T06:00:00Z'),
        true,
      );
      expect(report?.sessions.map((session) => session.sessionId)).toEqual([
        'exam',
      ]);
      expect(report?.students).toHaveLength(1);
      const expectedCounts = {
        present: 0,
        late: 0,
        absent: 0,
        leave: 0,
        pending: 0,
        total: 1,
        [status]: 1,
      };
      expect(report?.summary.counts).toEqual(expectedCounts);
      expect(report?.students[0]?.counts).toEqual(expectedCounts);
      expect(report?.sessions[0]?.counts).toEqual(expectedCounts);
      const expectedRate = ['present', 'late', 'leave'].includes(status)
        ? 100
        : 0;
      expect(report?.summary.attendanceRate).toBe(expectedRate);
      expect(report?.students[0]?.attendanceRate).toBe(expectedRate);
      // รอตรวจและลาอาจเป็นรูปหน้าของคนอื่น นักศึกษาไม่เห็นรูปและเวลาพบครั้งแรก
      const hidden = status === 'pending' || status === 'leave';
      const row = report?.students[0]?.sessions[0];
      expect(row).toMatchObject({
        status,
        imageUrl: hidden ? null : 'https://storage.test/own.jpg',
      });
      if (hidden) expect(row?.firstSeenAt).toBeNull();
      else expect(row?.firstSeenAt).not.toBeNull();
      expect(signedPaths).toEqual(hidden ? [] : [['own.jpg']]);
    },
  );
  it('ไม่นับขาดคาบก่อนเข้ารายชื่อและคาบที่กล้องไม่ได้บันทึก ส่วนรอตรวจไม่นับเป็นตัวหาร', async () => {
    const session = (id: string, day: string) => ({
      id,
      course_id: 'course-1',
      on_date: `2026-10-${day}`,
      kind: 'class',
      starts_at: `2026-10-${day}T02:00:00Z`,
      ends_at: `2026-10-${day}T05:00:00Z`,
      late_after_min: null,
      absent_after_min: null,
      out_of_room_limit_min: null,
    });
    const rows: Record<string, Record<string, unknown>[]> = {
      courses: [{ id: 'course-1', code: 'CS101', name: 'ทดสอบ', section: null }],
      attendance_rules: [],
      enrollments: [
        { course_id: 'course-1', student_code: '66000001', added_at: '2026-10-01T00:00:00Z' },
        { course_id: 'course-1', student_code: '66000002', added_at: '2026-10-15T00:00:00Z' },
      ],
      users: [
        { id: 'user-1', student_id: '66000001' },
        { id: 'user-2', student_id: '66000002' },
      ],
      sessions: [session('before', '10'), session('blank', '20'), session('after', '25')],
      attendance: [
        { session_id: 'before', student_id: 'user-1', status: 'present', first_seen_at: null },
        { session_id: 'after', student_id: 'user-1', status: 'present', first_seen_at: null },
        { session_id: 'after', student_id: 'user-2', status: 'pending', first_seen_at: null },
      ],
    };
    const db = {
      from: (table: string) => {
        let data = rows[table];
        const query = {
          // เอาเฉพาะคอลัมน์ที่ขอจริง
          select: (columns: string) => {
            if (table === 'enrollments') {
              const names = columns.split(',').map((c) => c.trim());
              data = data.map((row) => ({
                ...Object.fromEntries(names.map((n) => [n, row[n]])),
                course_id: row.course_id,
              }));
            }
            return query;
          },
          order: () => query,
          eq: (key: string, value: unknown) => {
            data = data.filter((row) => row[key] === value);
            return query;
          },
          in: (key: string, values: unknown[]) => {
            data = data.filter((row) => values.includes(row[key]));
            return query;
          },
          maybeSingle: async () => ({ data: data[0] ?? null, error: null }),
          range: async (from: number, to: number) => ({
            data: data.slice(from, to + 1),
            error: null,
          }),
        };
        return query;
      },
    };

    const report = await new SupabaseReportsRepo(
      db as unknown as SupabaseClient,
    ).getAttendanceReport('course-1', { kind: 'all' }, new Date('2026-10-30T00:00:00Z'));

    const [first, second] = report!.students;
    expect(first.sessions.map((s) => s.status)).toEqual(['present', 'unrecorded', 'present']);
    expect(first.attendanceRate).toBe(100);
    expect(second.sessions.map((s) => s.status)).toEqual(['unrecorded', 'unrecorded', 'pending']);
    expect(second.counts).toMatchObject({ absent: 0, pending: 1, total: 1 });
    expect(second.attendanceRate).toBe(0);
  });

  it('แถวลาจากการอนุมัติไม่ทำให้คาบที่กล้องไม่ได้ทำงานกลายเป็นขาด', async () => {
    const session = (id: string, day: string) => ({
      id,
      course_id: 'course-1',
      on_date: `2026-10-${day}`,
      kind: 'class',
      starts_at: `2026-10-${day}T02:00:00Z`,
      ends_at: `2026-10-${day}T05:00:00Z`,
      late_after_min: null,
      absent_after_min: null,
      out_of_room_limit_min: null,
    });
    const rows: Record<string, Record<string, unknown>[]> = {
      courses: [{ id: 'course-1', code: 'CS101', name: 'ทดสอบ', section: null }],
      attendance_rules: [],
      enrollments: [
        { course_id: 'course-1', student_code: '66000001', added_at: '2026-10-01T00:00:00Z' },
        { course_id: 'course-1', student_code: '66000002', added_at: '2026-10-01T00:00:00Z' },
      ],
      users: [
        { id: 'user-1', student_id: '66000001' },
        { id: 'user-2', student_id: '66000002' },
      ],
      sessions: [session('leave-only', '10'), session('manual', '11')],
      attendance: [
        { session_id: 'leave-only', student_id: 'user-2', status: 'leave', first_seen_at: null },
        { session_id: 'manual', student_id: 'user-2', status: 'present', first_seen_at: null, updated_by: 'teacher-1' },
      ],
    };
    const db = {
      from: (table: string) => {
        let data = rows[table];
        const query = {
          select: () => query,
          order: () => query,
          eq: (key: string, value: unknown) => {
            data = data.filter((row) => row[key] === value);
            return query;
          },
          in: (key: string, values: unknown[]) => {
            data = data.filter((row) => values.includes(row[key]));
            return query;
          },
          maybeSingle: async () => ({ data: data[0] ?? null, error: null }),
          range: async (from: number, to: number) => ({
            data: data.slice(from, to + 1),
            error: null,
          }),
        };
        return query;
      },
    };
    const report = await new SupabaseReportsRepo(
      db as unknown as SupabaseClient,
    ).getAttendanceReport('course-1', { kind: 'all' }, new Date('2026-10-30T00:00:00Z'));
    const [first, second] = report!.students;
    // คาบที่มีแค่แถวลา กล้องไม่ได้ทำงาน คนอื่นไม่นับเป็นขาด
    // คาบที่อาจารย์แก้เองมีแถว present จึงนับว่ามีข้อมูล
    expect(first.sessions.map((s) => s.status)).toEqual(['unrecorded', 'absent']);
    expect(second.sessions.map((s) => s.status)).toEqual(['leave', 'present']);
  });

  it('ดึงนักศึกษาทุกหน้าเมื่อรายชื่อเกินขีดจำกัด 1,000 แถว', async () => {
    const enrollments = Array.from({ length: 1001 }, (_, index) => ({
      student_code: String(66000001 + index),
    }));
    const data: Record<string, unknown[]> = {
      sessions: [
        {
          id: 'session-1',
          course_id: 'course-1',
          on_date: '2026-10-20',
          starts_at: '2026-10-20T09:00:00Z',
          ends_at: '2026-10-20T12:00:00Z',
          kind: 'class',
          title: null,
          late_after_min: null,
          absent_after_min: null,
          out_of_room_limit_min: null,
          rooms: { name: 'LAB 1' },
        },
      ],
      enrollments,
      users: enrollments.map((row) => ({
        id: row.student_code,
        student_id: row.student_code,
        full_name: 'นักศึกษา ทดสอบ',
      })),
      attendance: enrollments.map((row) => ({
        session_id: 'session-1',
        student_id: row.student_code,
        status: 'present',
        first_seen_at: '2026-10-20T09:01:00Z',
      })),
    };
    const db = {
      from: (table: string) => {
        if (table === 'courses') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'course-1',
                    code: 'CPE101',
                    name: 'Programming',
                    section: null,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'attendance_rules') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          };
        }
        const query = {
          select: () => query,
          eq: () => query,
          order: () => query,
          in: () => query,
          range: async (from: number, to: number) => ({
            data: data[table as keyof typeof data].slice(from, to + 1),
            error: null,
          }),
        };
        return query;
      },
    };

    const report = await new SupabaseReportsRepo(
      db as unknown as SupabaseClient,
    ).getAttendanceReport(
      'course-1',
      { kind: 'all' },
      new Date('2026-10-28T12:00:00Z'),
    );

    expect(report?.summary.totalStudents).toBe(1001);
    expect(report?.summary.counts.present).toBe(1001);
    expect(report?.students.at(-1)?.studentCode).toBe('66001001');
    expect(report?.students[0]?.sessions[0]).toMatchObject({
      roomName: 'LAB 1',
      firstSeenAt: '2026-10-20T09:01:00Z',
    });
  });

  it('คำนวณสรุปผล แยกคาบเรียนกับคาบสอบ และนับ absent อัตโนมัติเมื่อหมดคาบ', async () => {
    const now = new Date('2026-10-28T12:00:00Z');

    const fakeDb = {
      from: (table: string) => {
        if (table === 'courses') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'course-1',
                    code: 'CPE101',
                    name: 'Programming',
                    section: '1',
                    teacher_id: 'teacher-1',
                  },
                  error: null,
                }),
              }),
            }),
          };
        }

        if (table === 'sessions') {
          return {
            select: () => ({
              eq: () => ({
                order: () => ({
                  order: () => ({
                    range: async (from: number, to: number) => ({
                      data: [
                        {
                          id: 'sess-class',
                          course_id: 'course-1',
                          on_date: '2026-10-20',
                          starts_at: '2026-10-20T09:00:00Z',
                          ends_at: '2026-10-20T12:00:00Z', // หมดคาบแล้ว (< now)
                          kind: 'class',
                          title: null,
                          late_after_min: null,
                          absent_after_min: null,
                          out_of_room_limit_min: null,
                          rooms: { name: 'LAB 1' },
                        },
                        {
                          id: 'sess-exam',
                          course_id: 'course-1',
                          on_date: '2026-10-25',
                          starts_at: '2026-10-25T09:00:00Z',
                          ends_at: '2026-10-25T12:00:00Z', // หมดคาบแล้ว (< now)
                          kind: 'exam',
                          title: 'Midterm',
                          late_after_min: 10,
                          absent_after_min: null,
                          out_of_room_limit_min: null,
                          rooms: { name: 'HALL' },
                        },
                        {
                          id: 'sess-future',
                          course_id: 'course-1',
                          on_date: '2026-10-30',
                          starts_at: '2026-10-30T09:00:00Z',
                          ends_at: '2026-10-30T12:00:00Z', // ยังไม่ถึงคาบ (> now)
                          kind: 'class',
                          title: null,
                          late_after_min: null,
                          absent_after_min: null,
                          out_of_room_limit_min: null,
                          rooms: { name: 'LAB 1' },
                        },
                      ].slice(from, to + 1),
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        }

        if (table === 'enrollments') {
          return {
            select: () => ({
              eq: () => ({
                order: () => ({
                  range: async (from: number, to: number) => ({
                    data: [
                      { student_code: '66000001' },
                      { student_code: '66000002' },
                    ].slice(from, to + 1),
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }

        if (table === 'attendance_rules') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          };
        }

        if (table === 'users') {
          return {
            select: () => ({
              in: () => ({
                order: () => ({
                  range: async (from: number, to: number) => ({
                    data: [
                      {
                        id: 'user-1',
                        student_id: '66000001',
                        full_name: 'Student One',
                      },
                      {
                        id: 'user-2',
                        student_id: '66000002',
                        full_name: 'Student Two',
                      },
                    ].slice(from, to + 1),
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }

        if (table === 'attendance') {
          return {
            select: () => ({
              in: () => ({
                order: () => ({
                  order: () => ({
                    range: async (from: number, to: number) => ({
                      data: [
                        // คาบเรียน sess-class: user-1 มาเรียน, user-2 ลาป่วย
                        {
                          session_id: 'sess-class',
                          student_id: 'user-1',
                          status: 'present',
                          first_seen_at: '2026-10-20T09:05:00Z',
                        },
                        {
                          session_id: 'sess-class',
                          student_id: 'user-2',
                          status: 'leave',
                          first_seen_at: null,
                        },
                        // คาบสอบ sess-exam: user-1 สาย, user-2 ไม่มีแถว (หมดคาบแล้ว = ขาดสอบ absent)
                        {
                          session_id: 'sess-exam',
                          student_id: 'user-1',
                          status: 'late',
                          first_seen_at: '2026-10-25T09:20:00Z',
                        },
                      ].slice(from, to + 1),
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        }

        throw new Error(`Unexpected table: ${table}`);
      },
    };

    const repo = new SupabaseReportsRepo(fakeDb as unknown as SupabaseClient);
    const report = await repo.getAttendanceReport(
      'course-1',
      { kind: 'all' },
      now,
    );

    expect(report).not.toBeNull();
    expect(report!.course.code).toBe('CPE101');
    // นับเฉพาะคาบที่เริ่มแล้ว sess-future ยังไม่ถึงแต่ยังอยู่ในรายการคาบ
    expect(report!.summary.totalSessions).toBe(2);
    expect(report!.sessions).toHaveLength(3);
    expect(report!.students[0].totalSessions).toBe(2);
    expect(report!.summary.totalStudents).toBe(2);

    // ตรวจสอบ Student 1:
    // sess-class = present
    // sess-exam = late
    // sess-future = unrecorded (ยังไม่หมดคาบ)
    // counts: present: 1, late: 1, absent: 0, leave: 0, pending: 0, total: 2
    const s1 = report!.students.find((s) => s.studentCode === '66000001')!;
    expect(s1.counts.present).toBe(1);
    expect(s1.counts.late).toBe(1);
    expect(s1.counts.absent).toBe(0);
    expect(s1.counts.total).toBe(2);
    expect(s1.attendanceRate).toBe(100.0);

    // ตรวจสอบ Student 2:
    // sess-class = leave
    // sess-exam = absent (เพราะหมดคาบแล้วและไม่มีแถว)
    // sess-future = unrecorded
    // counts: present: 0, late: 0, absent: 1, leave: 1, pending: 0, total: 2
    const s2 = report!.students.find((s) => s.studentCode === '66000002')!;
    expect(s2.counts.leave).toBe(1);
    expect(s2.counts.absent).toBe(1);
    expect(s2.counts.total).toBe(2);
    expect(s2.attendanceRate).toBe(50.0); // (leave / total) * 100

    // ตรวจสอบ sessions
    const classSession = report!.sessions.find(
      (s) => s.sessionId === 'sess-class',
    )!;
    expect(classSession.kind).toBe('class');
    expect(classSession.counts.present).toBe(1);
    expect(classSession.counts.leave).toBe(1);

    const examSession = report!.sessions.find(
      (s) => s.sessionId === 'sess-exam',
    )!;
    expect(examSession.kind).toBe('exam');
    expect(examSession.counts.late).toBe(1);
    expect(examSession.counts.absent).toBe(1);
  });
});

it('ขอรายงานคาบเดียว ถามฐานเฉพาะคาบนั้นของวิชานั้น', async () => {
  const { db, requests } = fakeDb((request) => {
    if (request.path === 'courses') return request.single ? { id: 'c', code: 'CS101', name: 'ทดสอบ', section: null } : [{ id: 'c', code: 'CS101', name: 'ทดสอบ', section: null }];
    return page([], request);
  });
  await new SupabaseReportsRepo(db).getAttendanceReport('c', { kind: 'all', sessionId: 's1' }, new Date('2026-12-01T00:00:00Z'));
  await new SupabaseReportsRepo(db).getAttendanceReport('c', { kind: 'all' }, new Date('2026-12-01T00:00:00Z'));
  const asked = requests.filter(({ path }) => path === 'sessions').map(({ query }) => [query.course_id, query.id]);
  expect(asked).toEqual([['eq.c', 'eq.s1'], ['eq.c', undefined]]);
  // รายชื่อในรายงานเรียงตามรหัสนักศึกษา คาบเรียงตามวัน
  expect(requests.find(({ path }) => path === 'enrollments')!.query.order).toContain('student_code.asc');
  expect(requests.find(({ path }) => path === 'sessions')!.query.order).toMatch(/^(on_date|starts_at)\.asc/);
});

describe('คาบล่วงหน้าที่อนุมัติลาแล้ว', () => {
  const report = async (now: string) => {
    const session = (id: string, day: string) => ({
      id, course_id: 'c', on_date: `2026-12-${day}`, kind: 'class',
      starts_at: `2026-12-${day}T02:00:00Z`, ends_at: `2026-12-${day}T05:00:00Z`,
      late_after_min: null, absent_after_min: null, out_of_room_limit_min: null,
    });
    const rows: Record<string, Record<string, unknown>[]> = {
      courses: [{ id: 'c', code: 'CS101', name: 'ทดสอบ', section: null }],
      attendance_rules: [],
      enrollments: [{ course_id: 'c', student_code: '1', added_at: null }, { course_id: 'c', student_code: '2', added_at: null }],
      users: [{ id: 'u1', student_id: '1' }, { id: 'u2', student_id: '2' }],
      sessions: [session('past', '01'), session('next', '30')],
      attendance: [
        { session_id: 'past', student_id: 'u2', status: 'present' },
        { session_id: 'next', student_id: 'u1', status: 'leave' },
      ],
    };
    const db = {
      from: (table: string) => {
        let data = rows[table];
        const q = {
          select: () => q,
          order: () => q,
          eq: (key: string, value: unknown) => ((data = data.filter((row) => !(key in row) || row[key] === value)), q),
          in: (key: string, values: unknown[]) => ((data = data.filter((row) => values.includes(row[key]))), q),
          maybeSingle: async () => ({ data: data[0] ?? null, error: null }),
          range: async (from: number, to: number) => ({ data: data.slice(from, to + 1), error: null }),
        };
        return q;
      },
    } as unknown as SupabaseClient;
    return (await new SupabaseReportsRepo(db).getAttendanceReport('c', { kind: 'all' }, new Date(now)))!;
  };

  it('ยังไม่ถึงคาบ ไม่ดันอัตราเข้าเรียน แต่ยังเห็นว่าลาในรายการ', async () => {
    const { students, summary } = await report('2026-12-10T00:00:00Z');
    expect(students[0]).toMatchObject({ attendanceRate: 0, totalSessions: 1, counts: { absent: 1, leave: 0, total: 1 } });
    expect(students[0].sessions.map((s) => s.status)).toEqual(['absent', 'leave']);
    expect(summary.counts).toMatchObject({ present: 1, absent: 1, leave: 0, total: 2 });
  });

  it('พอคาบเริ่มแล้วจึงนับ', async () => {
    const { students } = await report('2026-12-30T02:00:00Z');
    expect(students[0]).toMatchObject({ attendanceRate: 50, totalSessions: 2, counts: { absent: 1, leave: 1, total: 2 } });
  });

  it('ข้อมูลไฟล์ส่งออกบอกว่าใครแก้และเหตุผลของใบลาที่อนุมัติ', async () => {
    const session = { id: 's1', course_id: 'c', on_date: '2026-11-01', kind: 'class', starts_at: '2026-11-01T02:00:00Z', ends_at: '2026-11-01T05:00:00Z' };
    const rows: Record<string, Record<string, unknown>[]> = {
      courses: [{ id: 'c', code: 'CS101', name: 'ทดสอบ', section: null }],
      attendance_rules: [{ course_id: 'c', late_after_min: 10, absent_after_min: 30, out_of_room_limit_min: 5, max_missed: 2 }],
      sessions: [session],
      enrollments: [{ course_id: 'c', student_code: '66000001' }, { course_id: 'c', student_code: '66000002' }],
      users: [{ id: 'u1', student_id: '66000001' }, { id: 'u2', student_id: '66000002' }],
      attendance: [
        { session_id: 's1', student_id: 'u1', status: 'present', updated_by: null },
        { session_id: 's1', student_id: 'u2', status: 'leave', updated_by: 'teacher' },
      ],
      leave_requests: [
        { session_id: 's1', student_id: 'u2', reason: 'ป่วย', status: 'approved' },
        { session_id: 's1', student_id: 'u1', reason: 'ไม่ผ่าน', status: 'rejected' },
      ],
    };
    const db = {
      from: (table: string) => {
        let data = rows[table];
        const query = {
          select: () => query,
          order: () => query,
          eq: (key: string, value: unknown) => { data = data.filter((row) => row[key] === value); return query; },
          in: (key: string, values: unknown[]) => { data = data.filter((row) => values.includes(row[key])); return query; },
          maybeSingle: async () => ({ data: data[0] ?? null, error: null }),
          range: async (from: number, to: number) => ({ data: data.slice(from, to + 1), error: null }),
        };
        return query;
      },
    } as unknown as SupabaseClient;
    const repo = new SupabaseReportsRepo(db);

    const source = (await repo.getExportSource('c', new Date('2026-11-02T00:00:00Z')))!;
    expect([...source.edited]).toEqual(['s1|66000002']);
    expect([...source.leaveReasons]).toEqual([['s1|66000002', 'ป่วย']]);
    expect(source.rules).toEqual({ lateAfterMin: 10, absentAfterMin: 30, outOfRoomLimitMin: 5, maxMissed: 2 });
    expect(await repo.getExportSource('none', new Date())).toBeNull();
    // รายงานปกติที่นักศึกษาก็ใช้ ต้องไม่มีสองอย่างนี้
    const report = await repo.getAttendanceReport('c', { kind: 'all' }, new Date('2026-11-02T00:00:00Z'));
    expect(JSON.stringify(report)).not.toMatch(/ป่วย|updated|edited/);
  });
});

describe('สรุปการมาเรียนของนักศึกษาคนเดียว', () => {
  const now = new Date('2027-01-10T00:00:00Z');
  const session = (id: string, course: string, day: string) => ({
    id, course_id: course, on_date: day, starts_at: `${day}T02:00:00Z`, ends_at: `${day}T05:00:00Z`, kind: 'class', title: null,
    late_after_min: null, absent_after_min: null, out_of_room_limit_min: null, cancelled_at: null, rooms: null,
  });
  const tables: Record<string, Record<string, unknown>[]> = {
    courses: [
      { id: 'c1', code: 'ZZ200', name: 'หลัง', section: null, teacher_id: 't1' }, { id: 'c2', code: 'AA100', name: 'ก่อน', section: null, teacher_id: 't1' },
    ],
    sessions: [session('s1', 'c1', '2027-01-04'), session('s2', 'c1', '2027-01-05'), session('กล้องไม่ทำงาน', 'c1', '2027-01-06'), session('s3', 'c2', '2027-01-04')],
    enrollments: [
      { course_id: 'c1', student_code: '66000001', added_at: '2026-12-01T00:00:00Z' }, { course_id: 'c2', student_code: '66000001', added_at: '2026-12-01T00:00:00Z' },
    ],
    users: [{ id: 'u1', student_id: '66000001', full_name: 'ก' }],
    attendance: [
      { session_id: 's1', student_id: 'u1', status: 'present', first_seen_at: '2027-01-04T02:00:00Z', image_path: null, updated_by: null },
      { session_id: 's2', student_id: 'u2', status: 'present', first_seen_at: '2027-01-05T02:00:00Z', image_path: null, updated_by: null },
      { session_id: 's3', student_id: 'u1', status: 'leave', first_seen_at: null, image_path: null, updated_by: 't1' },
    ],
  };
  const answer = (down?: string) =>
    fakeDb((request) => {
      if (request.path === down) return dbFails();
      let rows = tables[request.path] ?? [];
      for (const [column, rule] of Object.entries(request.query)) {
        if (rule.startsWith('eq.')) rows = rows.filter((row) => row[column] === rule.slice(3));
        if (rule.startsWith('in.(')) rows = rows.filter((row) => rule.slice(4, -1).split(',').includes(String(row[column])));
      }
      return page(rows, request);
    });

  it('รวมทุกวิชาเรียงตามรหัส คาบที่คนอื่นมีผลแต่ตัวเองไม่มีนับเป็นขาด คาบที่ไม่มีผลของใครเลยไม่นับ', async () => {
    const report = await new SupabaseReportsRepo(answer().db).getStudentAttendanceSummary('66000001', now);
    expect(report.courses.map(({ course, counts }) => [course.code, counts.present, counts.absent, counts.leave])).toEqual([
      ['AA100', 0, 0, 1], ['ZZ200', 1, 1, 0],
    ]);
    expect(report.summary.counts).toEqual({ present: 1, late: 0, absent: 1, leave: 1, pending: 0, total: 3 });
  });

  it('ยังไม่มีวิชา ได้สรุปว่าง', async () => {
    const report = await new SupabaseReportsRepo(answer().db).getStudentAttendanceSummary('66009999', now);
    expect(report.courses).toEqual([]);
    expect(report.summary.counts.total).toBe(0);
  });

  it.each(['enrollments', 'courses', 'attendance_rules', 'sessions', 'users', 'attendance'])('อ่าน %s ไม่ได้ ไม่สรุปว่าขาดเรียน', async (table) => {
    await expect(new SupabaseReportsRepo(answer(table).db).getStudentAttendanceSummary('66000001', now)).rejects.toMatchObject({ code: 'DB_UNAVAILABLE' });
  });
});

describe('จำนวนครั้งที่ขาดและลาเทียบกับที่อาจารย์ตั้งไว้', () => {
  const now = new Date('2026-12-10T00:00:00Z');
  const session = (id: string, day: string, kind = 'class', change = {}) => ({
    id, course_id: 'c1', on_date: day, starts_at: `${day}T02:00:00Z`, ends_at: `${day}T05:00:00Z`, kind, title: null,
    late_after_min: null, absent_after_min: null, out_of_room_limit_min: null, cancelled_at: null, rooms: null, ...change,
  });
  const row = (session_id: string, student_id: string, status: string) => ({ session_id, student_id, status, first_seen_at: null, image_path: null, updated_by: null });
  // u1 ขาด 3 พ.ย. ลา 10 พ.ย. ขาดสอบ 17 พ.ย. ขาด 24 พ.ย. = 3 ครั้ง · u2 มาทุกคาบ
  const make = (max: number | null, change: Record<string, Record<string, unknown>[]> = {}) => {
    const tables: Record<string, Record<string, unknown>[]> = {
      courses: [{ id: 'c1', code: 'CS101', name: 'ก', section: null, teacher_id: 't1' }],
      attendance_rules: [{ course_id: 'c1', late_after_min: 15, absent_after_min: null, out_of_room_limit_min: 15, max_missed: max }],
      sessions: [
        session('s1', '2026-11-03'), session('s2', '2026-11-10'), session('mid', '2026-11-17', 'exam'), session('s3', '2026-11-24'),
        session('งด', '2026-12-01', 'class', { cancelled_at: '2026-11-30T00:00:00Z' }), session('กล้องไม่ทำงาน', '2026-12-08'), session('หน้า', '2026-12-15'),
      ],
      enrollments: ['66000001', '66000002'].map((student_code) => ({ course_id: 'c1', student_code, added_at: '2026-11-01T00:00:00Z' })),
      users: [{ id: 'u1', student_id: '66000001', full_name: 'ก' }, { id: 'u2', student_id: '66000002', full_name: 'ข' }],
      attendance: [
        row('s1', 'u2', 'present'), row('s2', 'u1', 'leave'), row('s2', 'u2', 'late'), row('mid', 'u2', 'present'), row('s3', 'u1', 'absent'), row('s3', 'u2', 'present'),
        row('งด', 'u1', 'absent'), row('หน้า', 'u1', 'leave'),
      ],
      ...change,
    };
    return fakeDb((request) => {
      let rows = tables[request.path] ?? [];
      for (const [column, rules] of Object.entries(request.query)) for (const rule of rules.split(' & ')) {
        const value = rule.slice(rule.indexOf('.') + 1);
        if (rule.startsWith('eq.')) rows = rows.filter((item) => item[column] === value);
        if (rule.startsWith('gte.')) rows = rows.filter((item) => String(item[column]) >= value);
        if (rule.startsWith('lte.')) rows = rows.filter((item) => String(item[column]) <= value);
        if (rule.startsWith('in.(')) rows = rows.filter((item) => rule.slice(4, -1).replaceAll('"', '').split(',').includes(String(item[column])));
      }
      return page(rows, request);
    });
  };
  const missed = async (max: number | null, filter: Partial<AttendanceFilterDto> = {}) => {
    const { db, requests } = make(max);
    const report = await new SupabaseReportsRepo(db).getAttendanceReport('c1', { kind: 'all', ...filter }, now);
    return { all: report!.students.map((student) => student.missed), report: report!, people: requests.filter((request) => request.path === 'enrollments').map((request) => request.query.student_code), asked: requests.filter((request) => request.path === 'sessions' && !Number(request.query.offset)).length };
  };

  it('ไม่นับคาบสอบ คาบที่งด คาบที่กล้องไม่ได้เก็บข้อมูล และคาบล่วงหน้า', async () => {
    expect((await missed(2)).all).toEqual([{ count: 3, max: 2 }, { count: 0, max: 2 }]);
  });

  it('คาบที่มีแค่ใบลา กล้องไม่ได้ทำงาน ไม่นับทั้งคนลาและคนขาด มีผลของคนอื่นแล้วจึงนับทั้งคู่', async () => {
    const read = async (attendance: Record<string, unknown>[], filter: Partial<AttendanceFilterDto> = {}) =>
      (await new SupabaseReportsRepo(make(2, { sessions: [session('s1', '2026-11-03'), session('s2', '2026-11-10')], attendance }).db)
        .getAttendanceReport('c1', { kind: 'all', ...filter }, now))!;
    const rows = [row('s1', 'u1', 'present'), row('s1', 'u2', 'present'), row('s2', 'u1', 'leave')];
    const count = (report: Awaited<ReturnType<typeof read>>) => report.students.map((student) => student.missed!.count);
    const quiet = await read(rows);
    expect(count(quiet)).toEqual([0, 0]);
    expect(quiet.sessions.map((item) => item.recorded)).toEqual([true, false]);
    // ใบลายังแสดงในรายงานตามเดิม
    expect(quiet.students[0].counts).toMatchObject({ present: 1, leave: 1 });
    expect(quiet.students.map((student) => student.sessions[1].status)).toEqual(['leave', 'unrecorded']);
    for (const filter of [{ startDate: '2026-11-10' }, { sessionId: 's2' }, { studentCode: '66000001' }] as const)
      expect(count(await read(rows, filter))[0], JSON.stringify(filter)).toBe(0);

    // คนที่สามมีผลในคาบนั้น แปลว่ากล้องทำงานหรืออาจารย์เช็กให้แล้ว
    const ran = [...rows, row('s2', 'u3', 'present')];
    expect(count(await read(ran))).toEqual([1, 1]);
    expect(count(await read(ran, { studentCode: '66000001' }))).toEqual([1]);
  });

  it('กรองรายงานแบบไหน จำนวนครั้งยังนับจากทั้งวิชา', async () => {
    const expected = [{ count: 3, max: 2 }, { count: 0, max: 2 }];
    for (const filter of [{ kind: 'exam' }, { kind: 'class' }, { startDate: '2026-11-20' }, { endDate: '2026-11-05' }, { sessionId: 's1' }] as const) {
      expect((await missed(2, filter)).all, JSON.stringify(filter)).toEqual(expected);
    }
    const { all, report, people } = await missed(2, { startDate: '2026-11-20', studentCode: '66000001' });
    expect(all).toEqual([{ count: 3, max: 2 }]);
    // ขอของคนเดียวต้องไม่โหลดทั้งห้อง
    expect(new Set(people)).toEqual(new Set(['eq.66000001']));
    expect(report.students[0].counts).toMatchObject({ absent: 1, leave: 0, total: 1 });
  });

  it('วิชาที่ไม่จำกัดไม่มีจำนวนให้เทียบ และไม่ถามฐานข้อมูลเพิ่ม', async () => {
    expect(await missed(null, { startDate: '2026-11-20' })).toMatchObject({ all: [null, null], asked: 1 });
    expect((await missed(2)).asked).toBe(1);
    expect((await missed(2, { startDate: '2026-11-20' })).asked).toBe(2);
  });

  it('วันสอบ ขาดคาบเช้าไม่ตัดสิทธิ์สอบบ่ายวันเดียวกัน สอบเสร็จแล้วถึงนับ', async () => {
    const examDay = (at: string, exam = {}) => {
      const { db } = make(2, {
        sessions: [
          session('s1', '2026-11-03'), session('s2', '2026-11-10'),
          session('เช้า', '2026-11-17', 'class', { starts_at: '2026-11-17T00:00:00Z', ends_at: '2026-11-17T01:30:00Z' }),
          session('mid', '2026-11-17', 'exam', exam),
        ],
        attendance: [row('s1', 'u2', 'present'), row('s2', 'u1', 'leave'), row('s2', 'u2', 'late'), row('เช้า', 'u2', 'present')],
      });
      return { repo: new SupabaseReportsRepo(db), at: new Date(at) };
    };
    const counts = async (at: string, filter: Partial<AttendanceFilterDto> = {}, exam = {}) => {
      const day = examDay(at, exam);
      const report = await day.repo.getAttendanceReport('c1', { kind: 'all', ...filter }, day.at);
      return report!.students.map((student) => student.missed!.count);
    };
    for (const filter of [{}, { kind: 'class' }, { kind: 'exam' }, { startDate: '2026-11-10' }, { sessionId: 'เช้า' }] as const) {
      expect(await counts('2026-11-17T04:59:00Z', filter), JSON.stringify(filter)).toEqual([2, 0]);
      expect(await counts('2026-11-17T05:00:00Z', filter), JSON.stringify(filter)).toEqual([3, 0]);
    }
    expect(await counts('2026-11-17T03:00:00Z', {}, { cancelled_at: '2026-11-16T00:00:00Z' })).toEqual([3, 0]);

    const { repo, at } = examDay('2026-11-17T03:00:00Z');
    expect((await repo.getStudentAttendanceSummary('66000001', at)).courses[0].missed).toEqual({ count: 2, max: 2 });
  });

  it('นักศึกษาเห็นจำนวนของตัวเองในสรุปทุกวิชา', async () => {
    const summary = await new SupabaseReportsRepo(make(3).db).getStudentAttendanceSummary('66000001', now);
    expect(summary.courses.map((course) => course.missed)).toEqual([{ count: 3, max: 3 }]);
    expect((await new SupabaseReportsRepo(make(null).db).getStudentAttendanceSummary('66000001', now)).courses[0].missed).toBeNull();
  });
});
