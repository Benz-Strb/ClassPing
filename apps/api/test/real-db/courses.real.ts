import { randomUUID } from 'node:crypto';
import { addDays } from '../../src/sessions/plan-day.js';
import { errorCode, World, type Person } from './world.js';

const w = new World();
let admin: Person;
let teacher: Person;
let other: Person;
let roomA: string;
let roomB: string;
let count = 0;

beforeAll(async () => {
  const adminEmail = `zzt.${w.run.toLowerCase()}.admin@dpu.ac.th`;
  await w.open([adminEmail]);
  [admin, teacher, other, roomA, roomB] = await Promise.all([
    w.person(adminEmail, 'แอดมินทดสอบ'),
    w.teacher(),
    w.teacher('other'),
    w.room('A'),
    w.room('B'),
  ]);
});
beforeEach(() => w.goto(w.day, '07:00'));
afterAll(() => w.close());

async function course(by = teacher): Promise<string> {
  const { body } = await w.as(by).post('/courses').send({ code: w.code(++count), name: 'วิชาทดสอบ', section: '1' }).expect(201);
  return body.data.id as string;
}
const slot = (roomId: string, startTime: string, endTime: string, weekday = w.weekday) => ({ weekday, startTime, endTime, roomId });
const addSlot = (courseId: string, body: object, by = teacher) => w.as(by).post(`/courses/${courseId}/schedules`).send(body);
const sessions = (courseId: string) =>
  w.rows<{ id: string; on_date: string; starts_at: string; room_id: string; kind: string; cancelled_at: string | null }>(
    'sessions', { course_id: courseId }, 'id, on_date, starts_at, ends_at, room_id, kind, cancelled_at');
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });

describe('รายวิชา', () => {
  it('สร้าง แก้ และลบ พร้อมเกณฑ์เริ่มต้น', async () => {
    const { body } = await w.as(teacher).post('/courses').send({ code: ` ${w.code('x').toLowerCase()} `, name: ' วิชาแรก ', section: '' }).expect(201);
    const id = body.data.id as string;
    expect(body.data).toEqual({ id, code: w.code('X'), name: 'วิชาแรก', section: null, teacherId: teacher.id });
    expect((await w.as(teacher).get(`/courses/${id}/rules`)).body.data).toEqual({ lateAfterMin: 15, absentAfterMin: null, outOfRoomLimitMin: 15, maxMissed: null });

    await w.as(teacher).patch(`/courses/${id}`).send({ name: 'ชื่อใหม่', section: '12' }).expect(200);
    expect(await w.rows('courses', { id }, 'code, name, section')).toEqual([{ code: w.code('X'), name: 'ชื่อใหม่', section: '12' }]);

    await w.as(teacher).delete(`/courses/${id}`).expect(200);
    expect(await w.rows('courses', { id })).toEqual([]);
    expect(await w.rows('attendance_rules', { course_id: id })).toEqual([]);
    await w.as(teacher).get(`/courses/${id}`).expect(404);
  });

  it('อาจารย์เห็นเฉพาะวิชาตัวเอง แอดมินเห็นทุกวิชา', async () => {
    const id = await course();
    for (const send of [w.as(other).get(`/courses/${id}`), w.as(other).patch(`/courses/${id}`).send({ name: 'ยึด' }), w.as(other).delete(`/courses/${id}`)]) {
      const res = await send;
      expect([res.status, errorCode(res)]).toEqual([404, 'COURSE_NOT_FOUND']);
    }
    const ids = async (p: Person) => (await w.as(p).get('/courses')).body.data.map((c: { id: string }) => c.id);
    expect(await ids(teacher)).toContain(id);
    expect(await ids(other)).not.toContain(id);
    expect(await ids(admin)).toContain(id);
  });

  it('แอดมินมอบวิชาให้อาจารย์ได้ แต่ให้คนที่ไม่ใช่อาจารย์ไม่ได้', async () => {
    const send = (teacherId?: string) => w.as(admin).post('/courses').send({ code: w.code(++count), name: 'มอบหมาย', teacherId });
    expect(errorCode(await send())).toBe('TEACHER_REQUIRED');
    expect(errorCode(await send(admin.id))).toBe('INVALID_TEACHER');
    const { body } = await send(teacher.id).expect(201);
    await w.as(admin).patch(`/courses/${body.data.id}`).send({ teacherId: other.id }).expect(200);
    await w.as(other).get(`/courses/${body.data.id}`).expect(200);
    await w.as(teacher).get(`/courses/${body.data.id}`).expect(404);
  });

  it('แก้เกณฑ์แล้วอ่านได้ค่าใหม่ ค่าผิดไม่ถูกบันทึก', async () => {
    const id = await course();
    const rules = { lateAfterMin: 0, absentAfterMin: 240, outOfRoomLimitMin: 1, maxMissed: 3 };
    await w.as(teacher).put(`/courses/${id}/rules`).send(rules).expect(200);
    await w.as(teacher).put(`/courses/${id}/rules`).send({ ...rules, lateAfterMin: 30, absentAfterMin: 30 }).expect(400);
    await w.as(teacher).put(`/courses/${id}/rules`).send({ ...rules, maxMissed: -1 }).expect(400);
    expect((await w.as(teacher).get(`/courses/${id}/rules`)).body.data).toEqual(rules);
    await w.as(teacher).put(`/courses/${id}/rules`).send({ ...rules, maxMissed: null }).expect(200);
    expect(await w.rows('attendance_rules', { course_id: id }, 'max_missed')).toEqual([{ max_missed: null }]);
  });
});

describe('รายชื่อนักศึกษา', () => {
  it('เพิ่ม 500 คนครั้งเดียว วางซ้ำไม่เพิ่ม', async () => {
    const id = await course();
    const codes = Array.from({ length: 500 }, (_, i) => String(99_000_000 + i));
    const first = await w.as(teacher).post(`/courses/${id}/students`).send({ codes: codes.join('\n') }).expect(201);
    expect(first.body.data.added).toHaveLength(500);
    const again = await w.as(teacher).post(`/courses/${id}/students`).send({ codes: `${codes[0]}, ${codes[1]} abc 123` }).expect(201);
    expect(again.body.data).toEqual({ added: [], alreadyEnrolled: codes.slice(0, 2), invalid: ['abc', '123'] });
    const list = await w.as(teacher).get(`/courses/${id}/students`).expect(200);
    expect(list.body.data.map((s: { studentCode: string }) => s.studentCode)).toEqual(codes);
    await w.as(teacher).post(`/courses/${id}/students`).send({ codes: [...codes, '99111111'].join(' ') }).expect(400);
  });

  it('วิชาที่มี 1000 คนเห็นครบ เกินนั้นเพิ่มไม่ได้', async () => {
    const id = await course();
    const add = (from: number, count: number) =>
      w.as(teacher).post(`/courses/${id}/students`).send({ codes: Array.from({ length: count }, (_, i) => from + i).join(' ') });
    await add(99_100_000, 500).expect(201);
    await add(99_100_500, 500).expect(201);
    expect(errorCode(await add(99_101_000, 1))).toBe('COURSE_FULL');
    const list = await w.as(teacher).get(`/courses/${id}/students`).expect(200);
    expect(list.body.data).toHaveLength(1000);
  });

  it('เพิ่มพร้อมกันสองหน้าต่างไม่ชนกัน', async () => {
    const id = await course();
    const replies = await Promise.all(['99200001 99200002', '99200002 99200003'].map((codes) => w.as(teacher).post(`/courses/${id}/students`).send({ codes })));
    expect(replies.map((r) => r.status)).toEqual([201, 201]);
    expect(await w.rows('enrollments', { course_id: id })).toHaveLength(3);
  });

  it('เอาออกแล้วจำไว้ เพิ่มกลับเองได้', async () => {
    const id = await course();
    const student = await w.student('ทดสอบ เอาออก');
    await w.as(teacher).post(`/courses/${id}/students`).send({ codes: student.code }).expect(201);
    const [entry] = (await w.as(teacher).get(`/courses/${id}/students`)).body.data;
    expect(entry).toMatchObject({ studentCode: student.code, fullName: student.name, hasLoggedIn: true, identityVerified: false, faceEnrolled: false, faceImageUrl: null });

    await w.as(teacher).delete(`/courses/${id}/students/${student.code}`).expect(200);
    expect(await w.rows('enrollments', { course_id: id })).toEqual([]);
    expect(await w.rows('enrollment_removals', { course_id: id }, 'student_code')).toEqual([{ student_code: student.code }]);
    expect(errorCode(await w.as(teacher).delete(`/courses/${id}/students/${student.code}`))).toBe('STUDENT_NOT_IN_COURSE');
    await w.as(teacher).post(`/courses/${id}/students`).send({ codes: student.code }).expect(201);
    expect(await w.rows('enrollments', { course_id: id }, 'student_code')).toEqual([{ student_code: student.code }]);
  });
});

describe('ตารางเรียนและคาบ', () => {
  it('เพิ่มตารางแล้วได้คาบล่วงหน้า แก้และลบแล้วคาบเปลี่ยนตาม', async () => {
    const id = await course();
    const { body } = await addSlot(id, slot(roomA, '09:00', '12:00')).expect(201);
    expect(body.data).toMatchObject({ startTime: '09:00', endTime: '12:00', roomId: roomA, courseCode: w.code(count) });
    const [first, ...rest] = await sessions(id);
    expect(rest).toEqual([]);
    expect([first.on_date, time(first.starts_at), first.room_id]).toEqual([w.day, '09:00', roomA]);

    await w.as(teacher).patch(`/schedules/${body.data.id}`).send({ startTime: '10:00', roomId: roomB }).expect(200);
    const [moved] = await sessions(id);
    expect([moved.id, time(moved.starts_at), moved.room_id]).toEqual([first.id, '10:00', roomB]);
    const listed = await w.as(teacher).get(`/courses/${id}/schedules`).expect(200);
    expect(listed.body.data).toMatchObject([{ id: body.data.id, startTime: '10:00', roomId: roomB }]);
    await w.as(other).get(`/courses/${id}/schedules`).expect(404);

    await w.as(teacher).delete(`/schedules/${body.data.id}`).expect(200);
    expect(await sessions(id)).toEqual([]);
  });

  it('ห้องชนกับวิชาอื่น และเวลาชนในวิชาเดียวกัน', async () => {
    const [mine, theirs] = [await course(), await course(other)];
    await addSlot(mine, slot(roomA, '13:00', '15:00')).expect(201);
    expect(errorCode(await addSlot(theirs, slot(roomA, '14:00', '16:00'), other))).toBe('ROOM_CONFLICT');
    expect(errorCode(await addSlot(mine, slot(roomB, '14:00', '16:00')))).toBe('TIME_CONFLICT');
    await addSlot(theirs, slot(roomA, '15:00', '16:00'), other).expect(201);
    expect(errorCode(await addSlot(mine, slot(randomUUID(), '18:00', '19:00')))).toBe('ROOM_NOT_FOUND');
  });

  it('กดบันทึกตารางเดิมซ้อนกัน วิชายังมีคาบ', async () => {
    const id = await course();
    const replies = await Promise.all([1, 2].map(() => addSlot(id, slot(roomB, '19:00', '20:00'))));
    expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await sessions(id)).filter((s) => !s.cancelled_at)).toHaveLength(1);
  });

  it('งดสอน ย้ายเวลา แล้วยกเลิกการเปลี่ยน', async () => {
    const id = await course();
    const { body } = await addSlot(id, slot(roomA, '16:00', '17:00')).expect(201);
    const url = `/schedules/${body.data.id}/overrides/${w.day}`;
    await w.as(teacher).put(url).send({ cancelled: true }).expect(200);
    expect(await sessions(id)).toEqual([]);

    await w.as(teacher).put(url).send({ startTime: '17:00', endTime: '18:00', roomId: roomB }).expect(200);
    expect((await sessions(id)).map((s) => [time(s.starts_at), s.room_id])).toEqual([['17:00', roomB]]);
    const list = await w.as(teacher).get(`/courses/${id}/overrides?from=${w.day}&to=${addDays(w.day, 6)}`).expect(200);
    expect(list.body.data).toEqual([{ scheduleId: body.data.id, onDate: w.day, cancelled: false, roomId: roomB, startTime: '17:00', endTime: '18:00' }]);
    expect(await w.rows('schedule_overrides', { schedule_id: body.data.id })).toHaveLength(1);

    await w.as(teacher).delete(url).expect(200);
    expect((await sessions(id)).map((s) => time(s.starts_at))).toEqual(['16:00']);
    expect(errorCode(await w.as(teacher).delete(url))).toBe('OVERRIDE_NOT_FOUND');
    expect(errorCode(await w.as(teacher).put(`/schedules/${body.data.id}/overrides/${addDays(w.day, 1)}`).send({ cancelled: true }))).toBe('WRONG_WEEKDAY');
    expect(errorCode(await w.as(teacher).put(`/schedules/${body.data.id}/overrides/${addDays(w.day, -7)}`).send({ cancelled: true }))).toBe('DATE_IN_PAST');
  });

  it('งดสอนหลังกล้องเปิด คาบยังอยู่แต่ถูกยกเลิก แล้วเอากลับมาได้', async () => {
    const id = await course();
    const { body } = await addSlot(id, slot(roomB, '08:00', '09:00')).expect(201);
    const [before] = await sessions(id);
    const url = `/schedules/${body.data.id}/overrides/${w.day}`;
    w.goto(w.day, '07:45');
    expect(errorCode(await w.as(teacher).put(url).send({ startTime: '08:30' }))).toBe('SESSION_STARTED');
    await w.as(teacher).put(url).send({ cancelled: true }).expect(200);
    const [cancelled] = await sessions(id);
    expect([cancelled.id, cancelled.cancelled_at !== null]).toEqual([before.id, true]);
    await w.as(teacher).delete(url).expect(200);
    expect(await sessions(id)).toEqual([{ ...before, cancelled_at: null }]);
  });

  it('วันเสาร์อาทิตย์และหลัง 6 โมงเย็นสอนได้ เกินเวลาเปิดตึกหรือยาวเกินไม่ได้', async () => {
    const id = await course();
    await addSlot(id, slot(roomA, '18:00', '21:00', 6)).expect(201);
    await addSlot(id, slot(roomA, '09:00', '15:00', 0)).expect(201);
    await addSlot(id, slot(roomA, '20:00', '22:30', 3)).expect(400);
    await addSlot(id, slot(roomA, '08:00', '14:30', 3)).expect(400);
    await addSlot(id, slot(roomA, '12:00', '09:00', 3)).expect(400);
  });

  it('ดูคาบตามช่วงวัน พร้อมสถานะตามเวลา', async () => {
    const id = await course();
    await addSlot(id, slot(roomA, '20:00', '21:00')).expect(201);
    const status = async () => (await w.as(teacher).get(`/courses/${id}/sessions?from=${w.day}&to=${w.day}`).expect(200)).body.data.map((s: { status: string }) => s.status);
    expect(await status()).toEqual(['upcoming']);
    w.goto(w.day, '20:30');
    expect(await status()).toEqual(['live']);
    w.goto(w.day, '21:00');
    expect(await status()).toEqual(['ended']);
    await w.as(teacher).get(`/courses/${id}/sessions?from=${w.day}&to=${addDays(w.day, 60)}`).expect(400);
  });
});

describe('คาบสอบ', () => {
  const exam = (more: object = {}) => ({
    title: 'กลางภาค', date: w.day, start: '09:00', end: '11:00', roomId: roomB,
    lateAfterMin: 10, absentAfterMin: 30, outOfRoomLimitMin: 5, proctorIds: [other.id], ...more,
  });
  const create = (courseId: string, body: object, by = teacher) => w.as(by).post(`/courses/${courseId}/exams`).send(body);

  it('สอบแทนคาบเรียนที่ทับ ลบสอบแล้วคาบเรียนกลับมา', async () => {
    w.goto(w.day, '07:00');
    const id = await course();
    const day = addDays(w.day, 1);
    await addSlot(id, slot(roomB, '09:00', '12:00', (w.weekday + 1) % 7)).expect(201);
    expect(errorCode(await create(id, exam({ date: day })))).toBe('REPLACES_CLASS');
    const { body } = await create(id, exam({ date: day, replaceClasses: true })).expect(201);
    expect(body.data).toMatchObject({ title: 'กลางภาค', start: '09:00', end: '11:00', locked: false, proctors: [{ id: other.id }] });
    expect((await sessions(id)).map((s) => s.kind)).toEqual(['exam']);
    expect((await w.as(teacher).get(`/courses/${id}/exams`)).body.data).toHaveLength(1);

    await w.as(teacher).patch(`/exams/${body.data.id}`).send(exam({ date: day, title: 'แก้ชื่อ', proctorIds: [], replaceClasses: true })).expect(200);
    expect(await w.rows('session_proctors', { session_id: body.data.id })).toEqual([]);
    await w.as(teacher).delete(`/exams/${body.data.id}`).expect(200);
    expect((await sessions(id)).map((s) => s.kind)).toEqual(['class']);
  });

  it('บันทึกไม่สำเร็จ คาบเรียนไม่หาย', async () => {
    const id = await course();
    const day = addDays(w.day, 2);
    await addSlot(id, slot(roomB, '09:00', '12:00', (w.weekday + 2) % 7)).expect(201);
    expect(errorCode(await create(id, exam({ date: day, replaceClasses: true, proctorIds: [admin.id] })))).toBe('NOT_A_TEACHER');
    expect((await sessions(id)).map((s) => s.kind)).toEqual(['class']);
  });

  it('ห้องสอบชนวิชาอื่น และวิชาอื่นเพิ่มตารางทับห้องสอบไม่ได้', async () => {
    const [mine, theirs] = [await course(), await course(other)];
    const day = addDays(w.day, 3);
    await create(mine, exam({ date: day })).expect(201);
    expect(errorCode(await create(theirs, exam({ date: day, start: '10:00', end: '12:00', proctorIds: [] }), other))).toBe('ROOM_CONFLICT');
    expect(errorCode(await addSlot(theirs, slot(roomB, '10:00', '12:00', (w.weekday + 3) % 7), other))).toBe('ROOM_CONFLICT');
  });

  it('กล้องเปิดแล้วแก้ได้แค่คนคุม', async () => {
    const id = await course();
    const body = exam({ start: '14:00', end: '16:00' });
    const { body: made } = await create(id, body).expect(201);
    w.goto(w.day, '13:45');
    expect(errorCode(await w.as(teacher).patch(`/exams/${made.data.id}`).send({ ...body, title: 'อื่น' }))).toBe('SESSION_STARTED');
    expect(errorCode(await w.as(teacher).delete(`/exams/${made.data.id}`))).toBe('SESSION_STARTED');
    const { body: saved } = await w.as(teacher).patch(`/exams/${made.data.id}`).send({ ...body, proctorIds: [teacher.id, other.id, other.id] }).expect(200);
    expect(saved.data.proctors.map((p: Person) => p.id).sort()).toEqual([teacher.id, other.id].sort());
    expect(errorCode(await w.as(other).patch(`/exams/${made.data.id}`).send(body))).toBe('EXAM_NOT_FOUND');
  });

  it('กดสร้างซ้อนกันได้คาบสอบเดียว', async () => {
    const id = await course();
    const day = addDays(w.day, 4);
    await Promise.all([1, 2].map(() => create(id, exam({ date: day }))));
    expect(await sessions(id)).toHaveLength(1);
  });

  it('รายชื่ออาจารย์ให้เลือกคุมสอบ', async () => {
    const { body } = await w.as(teacher).get('/teachers').expect(200);
    expect(body.data).toContainEqual({ id: other.id, name: other.name, email: other.email });
    expect(body.data.map((t: Person) => t.id)).not.toContain(admin.id);
  });
});

it('ลบวิชาแล้วข้อมูลที่ผูกอยู่หายหมด', async () => {
  const id = await course();
  await w.as(teacher).post(`/courses/${id}/students`).send({ codes: '99300001' }).expect(201);
  const { body } = await addSlot(id, slot(roomA, '07:00', '07:45', (w.weekday + 1) % 7)).expect(201);
  await w.as(teacher).put(`/schedules/${body.data.id}/overrides/${addDays(w.day, 8)}`).send({ cancelled: true }).expect(200);
  await w.as(teacher).delete(`/courses/${id}`).expect(200);
  for (const table of ['schedules', 'sessions', 'enrollments', 'attendance_rules']) {
    expect(await w.rows(table, { course_id: id })).toEqual([]);
  }
  expect(await w.rows('schedule_overrides', { schedule_id: body.data.id })).toEqual([]);
  // งานแจ้งเตือนที่ฝากไว้ก่อนลบ ตัวส่งจะทิ้งเองเมื่อถึงเวลา ที่นี่ไม่มีตัวส่งจึงลบให้
  await vi.waitFor(async () => expect(await w.rows('notice_jobs', { 'payload->>courseId': id })).toHaveLength(1), { timeout: 10_000, interval: 200 });
  expect((await w.db.from('notice_jobs').delete().eq('payload->>courseId', id)).error).toBeNull();
});
