import { addDays } from '../../src/sessions/plan-day.js';
import { pdf, png } from './services.js';
import { errorCode, World, type Person } from './world.js';

const w = new World();
let teacher: Person;
let other: Person;
let room: string;
let roomName: string;
const DAY = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

beforeAll(async () => {
  await w.open();
  [teacher, other, room] = await Promise.all([w.teacher(), w.teacher('other'), w.room('T')]);
  roomName = `ZZT${w.run} T`;
});
beforeEach(() => w.goto(w.day, '07:00'));
afterAll(() => w.close());

const course = async (code: string, section = '1', by = teacher) =>
  (await w.as(by).post('/courses').send({ code, name: 'วิชาตาราง', section }).expect(201)).body.data.id as string;
const addSlot = (id: string, startTime: string, endTime: string, by = teacher, weekday = w.weekday) =>
  w.as(by).post(`/courses/${id}/schedules`).send({ weekday, startTime, endTime, roomId: room }).expect(201);
const roster = async (id: string) => (await w.rows<{ student_code: string }>('enrollments', { course_id: id })).map((r) => r.student_code).sort();

// เอกสารลงทะเบียนของนักศึกษา แถวละวิชา
const paper = (who: Person, lines: string[]) => ({
  text: ['ใบรายงานการลงทะเบียน ภาคเรียนที่ 1 ปีการศึกษา 2569', `เลขทะเบียน ${who.code} ${who.name}`, ...lines, `รายวิชาที่ลงทะเบียนทั้งหมด ${lines.length} รายวิชา`],
});
const line = (code: string, time: string, section = '001') =>
  `${code} วิชาตาราง ${section} 3 ภาษาไทย ${teacher.name} ${DAY[w.weekday]} ${time} ห้อง ${roomName} 1`;
const upload = (who: Person, answer: object, url = '/me/timetable/preview') =>
  w.as(who).post(url).attach('document', pdf(answer), { filename: 'ตาราง.pdf', contentType: 'application/pdf' });

describe('ตารางเรียนของนักศึกษา', () => {
  it('อัปโหลดแล้วเข้าวิชาที่วันเวลาตรง และเก็บตารางไว้', async () => {
    const student = await w.student('ตาราง ตรงกัน');
    const [match, wrongTime] = [w.paperCode(101), w.paperCode(102)];
    const [a, b] = [await course(match), await course(wrongTime)];
    await addSlot(a, '08:00', '09:00');
    await addSlot(b, '09:00', '10:00');
    const { body } = await upload(student, paper(student, [line(match, '08:00-09:00'), line(wrongTime, '09:30-10:30')])).expect(201);
    expect(body.data.identity).toEqual({ studentId: student.code, fullName: student.name });
    expect(body.data.results.map((r: { status: string }) => r.status)).toEqual(['enrolled', 'unmatched']);
    expect([await roster(a), await roster(b)]).toEqual([[student.code], []]);

    const saved = await w.as(student).get('/me/timetable').expect(200);
    expect(saved.body.data.rows.map((r: { courseCode: string }) => r.courseCode)).toEqual([match, wrongTime]);
    const again = await w.as(student).post('/me/timetable/enroll').send(saved.body.data).expect(201);
    expect(again.body.data.results.map((r: { status: string }) => r.status)).toEqual(['existing', 'unmatched']);

    // อาจารย์แก้เวลาให้ตรงทีหลัง นักศึกษาเข้าวิชาเอง
    const [slot] = await w.rows<{ id: string }>('schedules', { course_id: b });
    await w.as(teacher).patch(`/schedules/${slot.id}`).send({ startTime: '09:30', endTime: '10:30' }).expect(200);
    await w.as(teacher).patch(`/courses/${b}`).send({ name: 'วิชาตาราง' }).expect(200);
    expect(await roster(b)).toEqual([student.code]);
  });

  it('อัปโหลดก่อนที่อาจารย์จะลงตาราง อาจารย์ลงเมื่อไหร่ก็เข้าให้ คนที่ถูกเอาออกไม่กลับมา', async () => {
    const student = await w.student('มาก่อน อาจารย์');
    const code = w.paperCode(201);
    await upload(student, paper(student, [line(code, '16:00-17:00')])).expect(201);
    const row = { courseCode: code, courseName: 'วิชาตาราง', section: '1', teacherName: '', weekday: w.weekday, startTime: '16:00', endTime: '17:00', roomName };
    const made = await w.as(teacher).post('/teacher/timetable/import').send({ rows: [row] }).expect(201);
    expect(made.body.data).toMatchObject({ results: [{ status: 'imported' }], joined: 1 });
    const id = made.body.data.results[0].courseId as string;
    expect(await roster(id)).toEqual([student.code]);

    await w.as(teacher).delete(`/courses/${id}/students/${student.code}`).expect(200);
    const again = await w.as(teacher).post('/teacher/timetable/import').send({ rows: [row] }).expect(201);
    expect(again.body.data).toMatchObject({ results: [{ status: 'existing' }], joined: 0 });
    const own = await upload(student, paper(student, [line(code, '16:00-17:00')])).expect(201);
    expect(own.body.data.results.map((r: { status: string }) => r.status)).toEqual(['removed']);
    expect(await roster(id)).toEqual([]);
  });

  it('ใช้ตารางของคนอื่น แก้หลักฐานเอง หรือเพิ่มวิชาที่ไม่อยู่ในเอกสารไม่ได้', async () => {
    const [student, friend] = await Promise.all([w.student('เจ้าของ ตาราง'), w.student('เพื่อน ยืมใช้')]);
    const [mine, hidden] = [w.paperCode(301), w.paperCode(302)];
    const [, h] = [await course(mine), await course(hidden)];
    await addSlot(h, '11:00', '12:00');
    expect(errorCode(await upload(friend, paper(student, [line(mine, '08:00-09:00')])))).toBe('TIMETABLE_OWNER_MISMATCH');
    expect(await w.rows('saved_timetables', { user_id: friend.id })).toEqual([]);

    const { body } = await upload(student, paper(student, [line(mine, '08:00-09:00')])).expect(201);
    const { ownershipProof, rows } = body.data;
    expect(errorCode(await w.as(friend).put('/me/timetable').send({ rows, ownershipProof }))).toBe('TIMETABLE_VERIFICATION_REQUIRED');
    const verify = (who: Person) => w.as(who).post('/me/timetable/verify-owner').send({ ownershipProof });
    expect((await verify(student).expect(201)).body.data.identity.studentId).toBe(student.code);
    expect(errorCode(await verify(friend))).toBe('TIMETABLE_VERIFICATION_REQUIRED');
    const extra = { ...rows[0], courseCode: hidden, startTime: '11:00', endTime: '12:00' };
    const res = await w.as(student).put('/me/timetable').send({ rows: [...rows, extra], ownershipProof }).expect(200);
    expect(res.body.data.results.map((r: { status: string }) => r.status)).toEqual(['unmatched', 'failed']);
    expect(await roster(h)).toEqual([]);
  });

  it('ลบตารางแล้วไม่มีของค้าง ชื่อในวิชายังอยู่', async () => {
    const student = await w.student('ลบ ตาราง');
    const code = w.paperCode(401);
    const id = await course(code);
    await addSlot(id, '12:00', '13:00');
    await upload(student, paper(student, [line(code, '12:00-13:00')])).expect(201);
    await w.as(student).delete('/me/timetable').expect(200);
    expect((await w.as(student).get('/me/timetable')).body.data).toBeNull();
    expect(await w.rows('saved_timetables', { user_id: student.id })).toEqual([]);
    expect(await roster(id)).toEqual([student.code]);
  });

  it('ตารางหมดอายุแล้วไม่ใช้พาเข้าวิชา', async () => {
    const student = await w.student('ตาราง หมดอายุ');
    const code = w.paperCode(501);
    await upload(student, paper(student, [line(code, '14:00-15:00')])).expect(201);
    await w.db.from('saved_timetables').update({ saved_at: '2026-01-01T00:00:00Z', expires_at: '2026-06-01T00:00:00Z' }).eq('user_id', student.id);
    const id = await course(code);
    await addSlot(id, '14:00', '15:00');
    await w.as(teacher).patch(`/courses/${id}`).send({ section: '1' }).expect(200);
    expect(await roster(id)).toEqual([]);
    expect((await w.as(student).get('/me/timetable')).body.data).toBeNull();
  });

  it('ไฟล์ที่ไม่ใช่เอกสาร ไม่มีไฟล์ และอาจารย์ใช้ช่องของนักศึกษา', async () => {
    const student = await w.student();
    expect(errorCode(await w.as(student).post('/me/timetable/preview'))).toBe('DOCUMENT_REQUIRED');
    const text = await w.as(student).post('/me/timetable/preview').attach('document', Buffer.from('สวัสดี'), { filename: 'a.pdf', contentType: 'application/pdf' });
    expect(errorCode(text)).toBe('DOCUMENT_TYPE');
    const image = await w.as(student).post('/me/timetable/preview').attach('document', png({ text: ['อ่านไม่ออก'] }), { filename: 'a.png', contentType: 'image/png' });
    expect(errorCode(image)).toBe('TIMETABLE_IDENTITY_MISSING');
    await w.as(teacher).get('/me/timetable').expect(403);
  });
});

describe('ตารางสอนของอาจารย์', () => {
  const row = (code: string, startTime: string, endTime: string, more: object = {}) => ({
    courseCode: code, courseName: 'วิชานำเข้า', section: '2', teacherName: '', weekday: (w.weekday + 1) % 7, startTime, endTime, roomName, ...more,
  });

  it('นำเข้าทั้งตาราง แถวที่ผิดไม่ทำให้แถวอื่นหาย', async () => {
    const [a, b] = [w.paperCode(601), w.paperCode(602)];
    const { body } = await w.as(other).post('/teacher/timetable/import').send({
      rows: [row(a, '08:00', '09:00'), row(a, '13:00', '14:00'), row(b, '08:30', '09:30'), row(b, '10:00', '11:00', { roomName: 'ห้องที่ไม่มี' }), row(b, '15:00', '16:00')],
    }).expect(201);
    expect(body.data.results.map((r: { status: string }) => r.status)).toEqual(['imported', 'imported', 'failed', 'failed', 'imported']);
    const mine = await w.as(other).get('/teacher/timetable').expect(200);
    expect(mine.body.data.map((r: { courseCode: string; startTime: string }) => `${r.courseCode} ${r.startTime}`).sort()).toEqual([`${a} 08:00`, `${a} 13:00`, `${b} 15:00`]);
    expect(await w.rows('courses', { teacher_id: other.id })).toHaveLength(2);
  });

  it('นำเข้าให้วิชาเดียวเฉพาะแถวที่เป็นของวิชานั้น', async () => {
    const code = w.paperCode(701);
    const id = await course(code, '2', other);
    const { body } = await w.as(other).post(`/courses/${id}/timetable/import`).send({ rows: [row(code, '17:00', '18:00'), row(w.paperCode(999), '18:00', '19:00')] }).expect(201);
    expect(body.data.results.map((r: { status: string }) => r.status)).toEqual(['imported', 'failed']);
    const day = addDays(w.day, 1);
    expect(await w.rows('sessions', { course_id: id }, 'on_date')).toEqual([{ on_date: day }]);
    await w.as(teacher).post(`/courses/${id}/timetable/import`).send({ rows: [row(code, '19:00', '20:00')] }).expect(404);
  });

  it('อ่านเอกสารให้ตรวจก่อน ยังไม่บันทึก', async () => {
    const answer = { text: [line(w.paperCode(801), '08:00-09:00')] };
    const { body } = await upload(other, answer, '/teacher/timetable/preview').expect(201);
    expect(body.data.rows[0]).toMatchObject({ courseCode: w.paperCode(801), startTime: '08:00', endTime: '09:00' });
    expect(await w.rows('courses', { code: w.paperCode(801) })).toEqual([]);

    const own = await course(w.paperCode(802));
    const url = `/courses/${own}/timetable/preview`;
    expect((await upload(teacher, answer, url).expect(201)).body.data.rows).toHaveLength(1);
    expect(errorCode(await upload(other, answer, url))).toBe('COURSE_NOT_FOUND');
    expect(await w.rows('schedules', { course_id: own })).toEqual([]);
  });

  it('ล้างตารางสอนเฉพาะของตัวเอง คาบล่วงหน้าหายตาม วิชายังอยู่', async () => {
    const before = await w.rows('schedules', { room_id: room });
    const mine = (await w.as(other).get('/teacher/timetable')).body.data.length;
    const { body } = await w.as(other).delete('/teacher/timetable').expect(200);
    expect(body.data.removed).toBe(mine);
    expect(await w.rows('schedules', { room_id: room })).toHaveLength(before.length - mine);
    const courses = await w.rows<{ id: string }>('courses', { teacher_id: other.id });
    expect(courses).toHaveLength(3);
    for (const { id } of courses) expect(await w.rows('sessions', { course_id: id })).toEqual([]);
  });
});
