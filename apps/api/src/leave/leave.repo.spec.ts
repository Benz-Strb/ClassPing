import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseLeaveRepo } from './leave.repo.js';
import { dbFails, fakeDb as realDb } from '../../test/fixtures/fake-db.js';

it('ตรวจ enrollment ด้วยรหัสนักศึกษา แทน user UUID', async () => {
  const tables: Record<string, unknown> = {
    sessions: { course_id: 'course-1' },
    users: { student_id: '66000001' },
    enrollments: { student_code: '66000001' },
  };
  const calls: unknown[][] = [];
  const db = {
    from: (table: string) => {
      const q = {
        select: (column: string) => {
          calls.push([table, 'select', column]);
          return q;
        },
        eq: (column: string, value: string) => {
          calls.push([table, column, value]);
          return q;
        },
        is: () => q,
        maybeSingle: async () => ({ data: tables[table], error: null }),
      };
      return q;
    },
  };
  const repo = new SupabaseLeaveRepo(db as unknown as SupabaseClient);
  expect(await repo.studentCanRequest('user-uuid', 'session-1')).toBe(true);
  expect(calls).toContainEqual(['enrollments', 'student_code', '66000001']);
  expect(calls).not.toContainEqual(['enrollments', 'student_id', 'user-uuid']);
});

describe('รายการคาบที่ยื่นลาได้', () => {
  it('คืนชื่อวิชา เวลา และห้อง แทนการให้หน้า UI ใช้ UUID อย่างเดียว', async () => {
    const rows = [
      {
        id: 'session-1',
        course_id: 'course-1',
        kind: 'class',
        title: null,
        on_date: '2026-10-28',
        starts_at: '2026-10-28T02:00:00.000Z',
        ends_at: '2026-10-28T05:00:00.000Z',
        courses: {
          id: 'course-1',
          code: 'CS101',
          name: 'พื้นฐานการเขียนโปรแกรม',
          section: '1',
        },
        rooms: { name: 'LAB 1' },
        attendance: [],
      },
      // มาเรียนแล้วไม่ต้องลา ส่วนที่ขาดหรือรอตรวจยังขอลาได้
      { id: 'came', attendance: [{ status: 'present' }] },
      { id: 'late', attendance: [{ status: 'late' }] },
    ];
    const tableData: Record<string, unknown> = {
      users: { student_id: '66000001' },
      enrollments: [{ course_id: 'course-1' }],
      sessions: rows,
    };
    const db = {
      from: (table: string) => {
        if (table === 'users') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: tableData.users,
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'enrollments') {
          return {
            select: () => ({
              eq: async () => ({ data: tableData.enrollments, error: null }),
            }),
          };
        }
        return {
          select: () => ({
            in: () => ({
              is: () => ({
                eq: (column: string, value: string) => {
                  expect([column, value]).toEqual(['attendance.student_id', 'student-user']);
                  return {
                    order: () => ({
                      limit: async () => ({ data: tableData.sessions, error: null }),
                    }),
                  };
                },
              }),
            }),
          }),
        };
      },
    };

    const repo = new SupabaseLeaveRepo(db as unknown as SupabaseClient);
    await expect(repo.listEligibleSessions('student-user')).resolves.toEqual([
      {
        id: 'session-1',
        courseId: 'course-1',
        courseCode: 'CS101',
        courseName: 'พื้นฐานการเขียนโปรแกรม',
        section: '1',
        kind: 'class',
        title: null,
        onDate: '2026-10-28',
        startsAt: '2026-10-28T02:00:00.000Z',
        endsAt: '2026-10-28T05:00:00.000Z',
        roomName: 'LAB 1',
        cancelled: false,
      },
    ]);
  });
});

it('แยก unique violation เป็นคำขอลาซ้ำ', async () => {
  const db = {
    from: () => ({
      insert: () => ({
        select: () => ({
          single: async () => ({ data: null, error: { code: '23505' } }),
        }),
      }),
    }),
  };
  const repo = new SupabaseLeaveRepo(db as unknown as SupabaseClient);

  await expect(
    repo.createRequest({
      studentId: 'student-user',
      sessionId: 'session-1',
      reason: 'ป่วย',
      ocrText: '',
      ocrStatus: 'completed',
    }),
  ).rejects.toThrow('LEAVE_REQUEST_DUPLICATE');
});

it('รายการคำขอลามีรายละเอียดคาบและนักศึกษาให้ UI แสดงผล', async () => {
  const row = {
    id: 'leave-1',
    student_id: 'student-user',
    session_id: 'session-1',
    reason: 'ป่วย',
    status: 'pending',
    ocr_text: 'ใบลาป่วย',
    ocr_status: 'completed',
    reviewed_by: null,
    reviewed_at: null,
    review_note: null,
    created_at: '2026-10-28T01:00:00.000Z',
    leave_attachments: [],
    sessions: {
      id: 'session-1',
      course_id: 'course-1',
      kind: 'class',
      title: null,
      on_date: '2026-10-28',
      starts_at: '2026-10-28T02:00:00.000Z',
      ends_at: '2026-10-28T05:00:00.000Z',
      courses: {
        id: 'course-1',
        code: 'CS101',
        name: 'พื้นฐานการเขียนโปรแกรม',
        section: '1',
      },
      rooms: { name: 'LAB 1' },
    },
    users: {
      id: 'student-user',
      student_id: '66000001',
      full_name: 'นักศึกษา ทดสอบ',
    },
  };
  const db = {
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        order: () => ({ order: async () => ({ data: [row], error: null }) }),
      };
      return q;
    },
  };
  const repo = new SupabaseLeaveRepo(db as unknown as SupabaseClient);

  const [request] = await repo.listByStudent('student-user');
  expect(request.session).toMatchObject({
    id: 'session-1',
    courseCode: 'CS101',
    courseName: 'พื้นฐานการเขียนโปรแกรม',
    roomName: 'LAB 1',
  });
  expect(request.student).toEqual({
    id: 'student-user',
    studentId: '66000001',
    fullName: 'นักศึกษา ทดสอบ',
  });
});

it('ตรวจคำขอและเขียน attendance ผ่าน transaction เดียวใน database', async () => {
  const calls: unknown[][] = [];
  const db = {
    rpc: async (name: string, params: Record<string, unknown>) => {
      calls.push([name, params]);
      return { error: null };
    },
  };
  const repo = new SupabaseLeaveRepo(db as unknown as SupabaseClient);

  await repo.reviewRequest('leave-1', 'teacher-1', 'approved', 'หลักฐานครบ');

  expect(calls).toEqual([
    [
      'review_leave_request',
      {
        p_request_id: 'leave-1',
        p_teacher_id: 'teacher-1',
        p_decision: 'approved',
        p_review_note: 'หลักฐานครบ',
      },
    ],
  ]);
});

it.each([
  'LEAVE_REQUEST_NOT_FOUND',
  'LEAVE_REQUEST_FORBIDDEN',
  'LEAVE_REQUEST_NOT_PENDING',
])('ส่งต่อรหัสข้อผิดพลาดจาก transaction: %s', async (message) => {
  const db = { rpc: async () => ({ error: { message } }) };
  const repo = new SupabaseLeaveRepo(db as unknown as SupabaseClient);

  await expect(
    repo.reviewRequest('leave-1', 'teacher-1', 'approved', null),
  ).rejects.toThrow(message);
});

it('hasActiveRequest นับเฉพาะคำขอที่ยังไม่ถูกปฏิเสธ', async () => {
  const calls: unknown[][] = [];
  const db = {
    from: () => ({
      select: () => {
        const query = {
          eq: (...args: unknown[]) => (calls.push(['eq', ...args]), query),
          neq: (...args: unknown[]) => (calls.push(['neq', ...args]), query),
          limit: async () => ({ data: [{ id: 'leave-1' }], error: null }),
        };
        return query;
      },
    }),
  };
  const repo = new SupabaseLeaveRepo(db as unknown as SupabaseClient);

  await expect(repo.hasActiveRequest('student-user', 'session-1')).resolves.toBe(true);
  expect(calls).toContainEqual(['neq', 'status', 'rejected']);
  expect(calls).toContainEqual(['eq', 'student_id', 'student-user']);
  expect(calls).toContainEqual(['eq', 'session_id', 'session-1']);
});

it('ใบลาของอาจารย์กรองผ่านวิชาในคำสั่งเดียว และดึงครบเมื่อเกิน 1000 แถว', async () => {
  const all = Array.from({ length: 1003 }, (_, i) => ({
    id: `r${i}`,
    session_id: 's1',
    student_id: 'u1',
    reason: 'ป่วย',
    status: 'pending',
    created_at: '2026-12-01T00:00:00Z',
    sessions: { id: 's1', course_id: 'c1', courses: { id: 'c1' }, rooms: null },
  }));
  const filters: unknown[][] = [];
  const q = {
    select: () => q,
    eq: (...args: unknown[]) => (filters.push(args), q),
    order: () => q,
    range: async (from: number, to: number) => ({ data: all.slice(from, to + 1), error: null }),
  };
  const tables: string[] = [];
  const db = { from: (table: string) => (tables.push(table), q) } as unknown as SupabaseClient;

  const rows = await new SupabaseLeaveRepo(db).listForTeacher('teacher-1');
  expect(rows).toHaveLength(1003);
  expect(new Set(rows.map((r) => r.id)).size).toBe(1003);
  expect(new Set(tables)).toEqual(new Set(['leave_requests']));
  expect(filters).toContainEqual(['sessions.courses.teacher_id', 'teacher-1']);
  expect(filters).not.toContainEqual(['status', 'pending']);

  // เว็บถามใบที่รอตรวจบ่อย ต้องกรองตั้งแต่ในฐาน
  await new SupabaseLeaveRepo(db).listForTeacher('teacher-1', 'pending');
  expect(filters).toContainEqual(['status', 'pending']);
});

describe('ผลเช็กชื่อของคาบที่ขอลา', () => {
  const query = (data: unknown, calls: unknown[][] = []) => {
    const q: Record<string, unknown> = { then: (done: (value: unknown) => unknown) => Promise.resolve({ data, error: null }).then(done), maybeSingle: async () => ({ data, error: null }) };
    for (const name of ['select', 'eq', 'in', 'or']) q[name] = (...args: unknown[]) => (calls.push([name, ...args]), q);
    return q;
  };

  it('ถามเฉพาะคู่คาบกับนักศึกษาที่ต้องการ เฉพาะคนที่มาแล้ว ก้อนละไม่เกิน 40 คู่', async () => {
    const calls: unknown[][] = [];
    const row = { session_id: 's0', student_id: 'u0', status: 'present', first_seen_at: '2026-10-28T02:03:00Z' };
    const from = vi.fn(() => query([row], calls));
    const repo = new SupabaseLeaveRepo({ from } as unknown as SupabaseClient);
    const pairs = Array.from({ length: 41 }, (_, i) => ({ sessionId: `s${i}`, studentId: `u${i}` }));

    const found = await repo.checkIns(pairs);
    expect(from).toHaveBeenCalledTimes(2);
    expect(found[0]).toEqual({ sessionId: 's0', studentId: 'u0', status: 'present', firstSeenAt: '2026-10-28T02:03:00Z' });
    expect(calls).toContainEqual(['in', 'status', ['present', 'late']]);
    expect(calls).toContainEqual(['or', 'and(session_id.eq.s40,student_id.eq.u40)']);
    expect(await repo.checkIns([])).toEqual([]);
    expect(from).toHaveBeenCalledTimes(2);
  });

  it('ใบลาของวิชาตัวเอง ได้ผลเช็กชื่อของคาบและนักศึกษาในใบนั้น ยังไม่มีผลได้ null', async () => {
    const calls: unknown[][] = [];
    const rows = [{ session_id: 's0', student_id: 'u0', status: 'late', first_seen_at: null }];
    const from = vi.fn((table: string) => query(table === 'leave_requests' ? { session_id: 's0', student_id: 'u0' } : rows, calls));
    const repo = new SupabaseLeaveRepo({ from } as unknown as SupabaseClient);
    await expect(repo.checkInOf('leave-1', 'teacher-1')).resolves.toEqual({ sessionId: 's0', studentId: 'u0', status: 'late', firstSeenAt: null });
    expect(calls).toContainEqual(['or', 'and(session_id.eq.s0,student_id.eq.u0)']);
    rows.pop();
    await expect(repo.checkInOf('leave-1', 'teacher-1')).resolves.toBeNull();
  });

  it('ใบลาของวิชาอาจารย์คนอื่น ไม่บอกว่าเช็กชื่อแล้วหรือยัง', async () => {
    const calls: unknown[][] = [];
    const from = vi.fn(() => query(null, calls));
    const repo = new SupabaseLeaveRepo({ from } as unknown as SupabaseClient);
    await expect(repo.checkInOf('leave-1', 'teacher-2')).resolves.toBeNull();
    expect(calls).toContainEqual(['eq', 'sessions.courses.teacher_id', 'teacher-2']);
    expect(from).toHaveBeenCalledOnce();
  });
});

it('ใบลาที่ส่งพร้อมกันเรียงลำดับเดิมเสมอ', async () => {
  const orders: unknown[][] = [];
  const q: Record<string, unknown> = { then: (done: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(done) };
  for (const name of ['select', 'eq', 'order']) q[name] = (...args: unknown[]) => (name === 'order' && orders.push(args), q);
  await new SupabaseLeaveRepo({ from: () => q } as unknown as SupabaseClient).listByStudent('student-user');
  expect(orders.map(([column]) => column)).toEqual(['created_at', 'id']);
});

describe('ใบลากับฐานข้อมูล', () => {
  const input = { studentId: 'u1', sessionId: 's1', reason: 'ป่วย', ocrText: '', ocrStatus: 'pending' as const };
  const batch = { studentId: 'u1', sessionIds: ['s1', 's2'], reason: 'ป่วย', path: 'u1/a.pdf', fileName: 'a.pdf', mime: 'application/pdf', size: 9 };
  const answers = (tables: Record<string, unknown>) => realDb(({ path }) => tables[path] ?? []);

  it('คาบที่มาเรียนแล้วไม่ให้เลือกลา คาบที่ขาดหรือยังไม่มีผลยังลาได้', async () => {
    const session = (id: string, status?: string) => ({
      id, course_id: 'c1', kind: 'class', title: null, on_date: '2027-01-04', starts_at: 'a', ends_at: 'b', cancelled_at: null,
      courses: null, rooms: null, attendance: status ? [{ status }] : [],
    });
    const { db, requests } = answers({
      users: [{ student_id: '66000001' }],
      enrollments: [{ course_id: 'c1' }, { course_id: 'c1' }],
      sessions: [session('มา', 'present'), session('สาย', 'late'), session('ขาด', 'absent'), session('ว่าง')],
    });
    const options = await new SupabaseLeaveRepo(db).listEligibleSessions('u1');
    expect(options.map(({ id }) => id)).toEqual(['ขาด', 'ว่าง']);
    expect(options[0]).toMatchObject({ courseCode: '', courseName: '', section: null, roomName: '' });
    expect(requests[2].query).toMatchObject({ course_id: 'in.(c1)', cancelled_at: 'is.null', 'attendance.student_id': 'eq.u1' });
  });

  it.each([[{ users: [{ student_id: null }] }], [{ users: [{ student_id: '66000001' }] }]])('ยังไม่มีรหัสหรือไม่มีวิชา ไม่มีคาบให้ลา', async (tables) => {
    const { db, requests } = answers(tables);
    expect(await new SupabaseLeaveRepo(db).listEligibleSessions('u1')).toEqual([]);
    expect(requests.some(({ path }) => path === 'sessions')).toBe(false);
  });

  it.each([
    ['ไม่มีคาบ', {}, false],
    ['ไม่มีรหัสนักศึกษา', { sessions: [{ course_id: 'c1' }], users: [{ student_id: null }] }, false],
    ['ไม่ได้ลงวิชานี้', { sessions: [{ course_id: 'c1' }], users: [{ student_id: '66000001' }] }, false],
    ['ลงวิชานี้', { sessions: [{ course_id: 'c1' }], users: [{ student_id: '66000001' }], enrollments: [{ student_code: '66000001' }] }, true],
  ])('สิทธิ์ยื่นลา: %s', async (_name, tables, expected) => {
    const { db } = answers(tables);
    expect(await new SupabaseLeaveRepo(db).studentCanRequest('u1', 's1')).toBe(expected);
  });

  it('ส่งใบเดียวและหลายคาบเก็บข้อมูลครบ', async () => {
    const { db, requests } = realDb(({ path }) => (path === 'leave_requests' ? { id: 'q1' } : [{ id: 'q1' }, { id: 'q2' }]));
    const repo = new SupabaseLeaveRepo(db);
    expect(await repo.createRequest(input)).toEqual({ id: 'q1' });
    expect(await repo.createBatch(batch)).toEqual([{ id: 'q1' }, { id: 'q2' }]);
    expect(requests.map(({ body }) => body)).toEqual([
      { student_id: 'u1', session_id: 's1', reason: 'ป่วย', document_details: {}, ocr_text: '', ocr_status: 'pending' },
      {
        p_student_id: 'u1', p_session_ids: ['s1', 's2'], p_reason: 'ป่วย', p_document_details: {},
        p_storage_path: 'u1/a.pdf', p_file_name: 'a.pdf', p_mime_type: 'application/pdf', p_file_size: 9,
      },
    ]);
  });

  it('ส่งหลายคาบ: ซ้ำกับคาบที่ไม่ได้ลงบอกคนละแบบ', async () => {
    const send = (code: string) => new SupabaseLeaveRepo(realDb(() => dbFails(code, 'x', 400)).db).createBatch(batch);
    await expect(send('23505')).rejects.toThrow('LEAVE_REQUEST_DUPLICATE');
    await expect(send('P0002')).rejects.toMatchObject({ code: 'SESSION_NOT_FOUND' });
  });

  it('ผลอ่านเอกสารเขียนได้เฉพาะใบที่ยังรอผล และใบที่ค้างนานถือว่าอ่านไม่ได้', async () => {
    const { db, requests } = realDb(() => new Response(null, { status: 204 }));
    const repo = new SupabaseLeaveRepo(db);
    await repo.saveOcrResult('q1', 'ใบลาป่วย', 'completed');
    await repo.failStaleOcr(new Date('2027-01-04T02:00:00Z'));
    expect(requests[0]).toMatchObject({ query: { id: 'eq.q1', ocr_status: 'eq.pending' }, body: { ocr_text: 'ใบลาป่วย', ocr_status: 'completed' } });
    expect(requests[1]).toMatchObject({ query: { ocr_status: 'eq.pending', created_at: 'lt.2027-01-04T02:00:00.000Z' }, body: { ocr_status: 'failed' } });
  });

  it('ไฟล์หลักฐานเก็บ ผูกกับใบลา และลบทิ้งเมื่อส่งไม่สำเร็จ', async () => {
    const { db, requests } = realDb(({ path }) => (path.startsWith('object') ? { Key: 'x' } : new Response(null, { status: 204 })));
    const repo = new SupabaseLeaveRepo(db);
    await repo.uploadEvidence('u1/a.pdf', Buffer.from('x'), 'application/pdf');
    await repo.createAttachment({ requestId: 'q1', path: 'u1/a.pdf', fileName: 'a.pdf', mime: 'application/pdf', size: 9 });
    await repo.deleteEvidence('u1/a.pdf');
    await repo.deleteRequest('q1');
    expect(requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
      'POST object/leave-evidence/u1/a.pdf', 'POST leave_attachments', 'DELETE object/leave-evidence', 'DELETE leave_requests',
    ]);
    expect(requests[1].body).toEqual({ leave_request_id: 'q1', storage_path: 'u1/a.pdf', file_name: 'a.pdf', mime_type: 'application/pdf', file_size: 9 });
    expect(requests[2].body).toEqual({ prefixes: ['u1/a.pdf'] });
    expect(requests[3].query.id).toBe('eq.q1');
  });

  describe('เปิดดูหลักฐาน', () => {
    const tables = {
      leave_requests: [{ student_id: 'u1', session_id: 's1' }],
      sessions: { course_id: 'c1' },
      courses: { teacher_id: 't1' },
      leave_attachments: [{ storage_path: 'u1/a.pdf' }],
      'object/sign/leave-evidence/u1/a.pdf': { signedURL: '/object/sign/leave-evidence/u1/a.pdf?token=x' },
    };

    it.each([['u1', 'student'], ['t1', 'teacher']] as const)('เจ้าของใบกับผู้สอนเปิดได้: %s', async (user, role) => {
      const { db } = answers(tables);
      expect(await new SupabaseLeaveRepo(db).signedEvidenceUrl('q1', user, role)).toContain('u1/a.pdf?token=x');
    });

    it.each([
      ['u2', 'student', tables, 'LEAVE_REQUEST_FORBIDDEN'],
      ['t2', 'teacher', tables, 'LEAVE_REQUEST_FORBIDDEN'],
      ['u1', 'student', {}, 'LEAVE_REQUEST_NOT_FOUND'],
      ['u1', 'student', { ...tables, leave_attachments: [] }, 'EVIDENCE_NOT_FOUND'],
    ] as const)('คนอื่นเปิดไม่ได้ ไม่มีใบหรือไม่มีไฟล์ก็บอก: %s %s', async (user, role, data, error) => {
      const { db, requests } = answers(data);
      await expect(new SupabaseLeaveRepo(db).signedEvidenceUrl('q1', user, role)).rejects.toThrow(error);
      expect(requests.some(({ path }) => path.startsWith('object/sign'))).toBe(false);
    });
  });

  it('อนุมัติใบที่มีใบใหม่แทนแล้วบอกว่าซ้ำ ไม่บอกว่าระบบล่ม', async () => {
    const { db } = realDb(() => dbFails('23505', 'dup', 409));
    await expect(new SupabaseLeaveRepo(db).reviewRequest('q1', 't1', 'approved', null)).rejects.toMatchObject({ code: 'LEAVE_REQUEST_DUPLICATE' });
  });
});

describe('คำสั่งที่ส่งไปฐานข้อมูลของใบลา', () => {
  it('ไฟล์หลักฐานไม่เขียนทับของเดิม และลิงก์เปิดดูอยู่ได้ 10 นาที', async () => {
    const tables: Record<string, unknown> = {
      leave_requests: [{ student_id: 'u1', session_id: 's1' }],
      leave_attachments: [{ storage_path: 'u1/a.pdf' }],
      'object/leave-evidence/u1/a.pdf': { Key: 'x' },
      'object/sign/leave-evidence/u1/a.pdf': { signedURL: '/object/sign/leave-evidence/u1/a.pdf?token=x' },
    };
    const { db, requests } = realDb(({ path }) => tables[path] ?? []);
    const repo = new SupabaseLeaveRepo(db);
    await repo.uploadEvidence('u1/a.pdf', Buffer.from('x'), 'application/pdf');
    await repo.signedEvidenceUrl('q1', 'u1', 'student');
    expect(requests[0]).toMatchObject({ method: 'POST', path: 'object/leave-evidence/u1/a.pdf', overwrite: false });
    expect(requests.at(-1)).toMatchObject({ path: 'object/sign/leave-evidence/u1/a.pdf', body: { expiresIn: 600 } });
  });

  it('ใบลาของตัวเองเรียงใหม่สุดก่อน', async () => {
    const { db, requests } = realDb(() => []);
    await new SupabaseLeaveRepo(db).listByStudent('u1');
    expect(requests[0].query).toMatchObject({ student_id: 'eq.u1', order: 'created_at.desc,id.asc' });
  });

  it('ยังไม่มีรหัสนักศึกษา ไม่ถามรายวิชาต่อ', async () => {
    const { db, requests } = realDb(({ path }) => (path === 'sessions' ? { course_id: 'c1' } : { student_id: null }));
    const repo = new SupabaseLeaveRepo(db);
    expect(await repo.studentCanRequest('u1', 's1')).toBe(false);
    expect(await repo.listEligibleSessions('u1')).toEqual([]);
    expect(requests.map(({ path }) => path)).not.toContain('enrollments');
  });
});
