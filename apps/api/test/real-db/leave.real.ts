import { jpeg, pdf, png } from './services.js';
import { errorCode, World, type Person } from './world.js';

const w = new World();
let teacher: Person;
let other: Person;

beforeAll(async () => {
  await w.open();
  [teacher, other] = await Promise.all([w.teacher(), w.teacher('other')]);
});
afterAll(() => w.close());

const HOURS = ['08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20'];
let next = 0;

// วิชาใหม่ในห้องใหม่ มีคาบวันเดียวกันตามจำนวนที่ขอ
async function course(students: Person[], count = 1) {
  const label = `L${next++}`;
  w.goto(w.day, '07:00');
  const room = await w.room(label);
  const made = await w.as(teacher).post('/courses').send({ code: w.code(label), name: 'วิชาใบลา', section: '1' }).expect(201);
  const id = made.body.data.id as string;
  await w.as(teacher).post(`/courses/${id}/students`).send({ codes: students.map((s) => s.code).join(' ') }).expect(201);
  for (const hour of HOURS.slice(0, count)) {
    await w.as(teacher).post(`/courses/${id}/schedules`).send({ weekday: w.weekday, startTime: `${hour}:00`, endTime: `${hour}:50`, roomId: room }).expect(201);
  }
  const rows = await w.rows<{ id: string; starts_at: string }>('sessions', { course_id: id });
  return { id, sessions: rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at)).map((s) => s.id) };
}

const paper = (name: string) => ({ text: ['ใบรับรองแพทย์', `นาย${name}`, 'ควรหยุดพัก 1 วัน'] });
const attach = (who: Person, path: string, fields: Record<string, string>, file: Buffer = pdf(paper(who.name)), type = 'application/pdf', name = 'ใบรับรอง.pdf') => {
  const req = w.as(who).post(path);
  for (const [key, value] of Object.entries(fields)) req.field(key, value);
  return req.attach('evidence', file, { filename: name, contentType: type });
};
const send = (who: Person, sessions: string[], ...file: [Buffer?, string?, string?]) =>
  attach(who, '/leave-requests', { reason: 'ป่วยเป็นไข้', ...(sessions.length > 1 ? { sessionIds: JSON.stringify(sessions) } : { sessionId: sessions[0] }) }, ...file);
const review = (who: Person, id: string, body: object) => w.as(who).post(`/leave-requests/${id}/review`).send(body);
const requests = (student: Person) => w.rows<{ id: string; status: string; ocr_status: string; session_id: string }>('leave_requests', { student_id: student.id });

describe('นักศึกษายื่นลา', () => {
  it('ส่งแล้วอาจารย์เห็น ไฟล์เปิดได้ คนอื่นเปิดไม่ได้', async () => {
    const [student, friend] = await Promise.all([w.student('สมชาย ใจดี'), w.student('สมปอง อยากรู้')]);
    const c = await course([student, friend]);
    const listed = await w.as(student).get('/leave-requests/sessions').expect(200);
    expect(listed.body.data.map((s: { id: string }) => s.id)).toEqual(c.sessions);

    const file = pdf(paper(student.name));
    const draft = await attach(student, '/leave-requests/preview', { sessionId: c.sessions[0] }, file).expect(200);
    expect(draft.body.data).toMatchObject({ nameCheck: 'match', warnings: [] });
    const { body } = await send(student, c.sessions, file).expect(201);
    expect(body.data).toMatchObject({ status: 'pending', ocrStatus: 'completed' });
    const id = body.data.id as string;

    const [pending] = (await w.as(teacher).get('/leave-requests/pending').expect(200)).body.data.filter((r: { id: string }) => r.id === id);
    expect(pending).toMatchObject({ sessionId: c.sessions[0], student: { studentId: student.code }, warnings: [], checkIn: null });
    expect(pending.ocrText).toContain('ใบรับรองแพทย์');
    for (const who of [student, teacher]) {
      const link = await w.as(who).get(`/leave-requests/${id}/evidence`).expect(200);
      const opened = await fetch(link.body.data.url);
      expect([opened.status, opened.headers.get('content-type')]).toEqual([200, 'application/pdf']);
      expect(Buffer.from(await opened.arrayBuffer()).equals(file)).toBe(true);
    }
    for (const who of [friend, other]) await w.as(who).get(`/leave-requests/${id}/evidence`).expect(403);
    expect((await w.as(other).get('/leave-requests/review')).body.data).toEqual([]);
    const [attachment] = await w.rows<{ file_name: string }>('leave_attachments', { leave_request_id: id });
    expect(attachment.file_name).toBe('ใบรับรอง.pdf');
  });

  it('ลาหลายคาบใช้ไฟล์เดียว คาบใดใช้ไม่ได้ก็ไม่บันทึกเลย', async () => {
    const student = await w.student('หลาย คาบเรียน');
    const c = await course([student], 3);
    const stranger = await course([await w.student()]);
    expect(errorCode(await send(student, [c.sessions[0], stranger.sessions[0]]))).toBe('SESSION_NOT_FOUND');
    expect(await requests(student)).toEqual([]);
    const { body } = await send(student, c.sessions).expect(201);
    expect(body.data.requestIds).toHaveLength(3);
    const saved = await requests(student);
    expect(saved.map((r) => r.ocr_status)).toEqual(['completed', 'completed', 'completed']);
    expect(await w.files('leave-evidence', student.id)).toHaveLength(1);
    expect(errorCode(await send(student, c.sessions))).toBe('LEAVE_REQUEST_DUPLICATE');
    expect(await w.files('leave-evidence', student.id)).toHaveLength(1);
  });

  it('ส่ง 30 คาบได้ 31 คาบไม่ได้', async () => {
    const student = await w.student('คาบ เยอะมาก');
    const courses = [await course([student], 13), await course([student], 13), await course([student], 5)];
    const all = courses.flatMap((c) => c.sessions);
    expect(all).toHaveLength(31);
    expect(errorCode(await send(student, all))).toBe('BAD_REQUEST');
    await send(student, all.slice(0, 30)).expect(201);
    expect(await requests(student)).toHaveLength(30);
    // สร้าง 31 คาบทีละคาบใช้เวลาเกือบนาที
  }, 180_000);

  it('กดส่งซ้อนกัน ได้คำขอเดียวและไม่มีไฟล์ค้าง', async () => {
    const student = await w.student('กด สองครั้ง');
    const [one, many] = [await course([student]), await course([student], 2)];
    for (const sessions of [one.sessions, many.sessions]) {
      const replies = await Promise.all([send(student, sessions), send(student, sessions)]);
      expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
    }
    expect(await requests(student)).toHaveLength(3);
    expect(await w.files('leave-evidence', student.id)).toHaveLength(2);
  });

  it('ใบของคนอื่น ไฟล์ผิดชนิด ไม่มีเหตุผล และคาบที่ยกเลิก ส่งไม่ได้', async () => {
    const student = await w.student('เจ้าของ ใบจริง');
    const c = await course([student], 2);
    const refused = [
      [await send(student, [c.sessions[0]], pdf(paper('วิชัย คนอื่น'))), 'LEAVE_NAME_MISMATCH'],
      [await send(student, [c.sessions[0]], Buffer.from('ไม่ใช่รูป'), 'image/png', 'a.png'), 'INVALID_EVIDENCE'],
      [await send(student, [c.sessions[0]], Buffer.from('zip'), 'application/zip', 'a.zip'), 'UNSUPPORTED_EVIDENCE'],
      [await attach(student, '/leave-requests', { sessionId: c.sessions[0], reason: '  ' }), 'REASON_REQUIRED'],
      [await w.as(student).post('/leave-requests').field('sessionId', c.sessions[0]).field('reason', 'ป่วย'), 'EVIDENCE_REQUIRED'],
    ] as const;
    expect(refused.map(([res]) => errorCode(res))).toEqual(refused.map(([, code]) => code));
    const [{ schedule_id, on_date }] = await w.rows<{ schedule_id: string; on_date: string }>('sessions', { id: c.sessions[1] });
    await w.as(teacher).put(`/schedules/${schedule_id}/overrides/${on_date}`).send({ cancelled: true }).expect(200);
    expect(errorCode(await send(student, [c.sessions[1]]))).toBe('SESSION_NOT_FOUND');
    expect([await requests(student), await w.files('leave-evidence', student.id)]).toEqual([[], []]);
    await send(teacher, [c.sessions[0]]).expect(403);
  });

  it('ตัวอ่านล่มก็ยังส่งได้ แล้วบอกอาจารย์ว่าอ่านไม่สำเร็จ', async () => {
    const student = await w.student('ตัวอ่าน ล่มอยู่');
    const c = await course([student]);
    const broken = jpeg({ error: { status: 503, code: 'OCR_DOWN' } });
    const { body } = await send(student, c.sessions, broken, 'image/jpeg', 'a.jpg').expect(201);
    expect(body.data.ocrStatus).toBe('pending');
    await vi.waitFor(async () => expect((await requests(student))[0].ocr_status).toBe('failed'), { timeout: 20_000, interval: 300 });
  });
});

describe('อาจารย์ตรวจใบลา', () => {
  it('อนุมัติแล้วผลเช็กชื่อเป็นลา แก้กลับไม่ได้ทั้งสองทาง', async () => {
    const student = await w.student('อนุมัติ แล้วนะ');
    const c = await course([student]);
    const id = (await send(student, c.sessions).expect(201)).body.data.id as string;
    await review(other, id, { decision: 'approved' }).expect(403);
    await review(student, id, { decision: 'approved' }).expect(403);
    await review(teacher, id, { decision: 'approved', reviewNote: ' หายไว ๆ ' }).expect(200);
    const [row] = await w.rows('attendance', { session_id: c.sessions[0], student_id: student.id });
    expect(row).toMatchObject({ status: 'leave', updated_by: teacher.id });
    expect(errorCode(await review(teacher, id, { decision: 'rejected' }))).toBe('LEAVE_REQUEST_NOT_PENDING');
    const path = `/sessions/${c.sessions[0]}/attendance/${student.code}`;
    expect(errorCode(await w.as(teacher).patch(path).send({ status: 'present' }))).toBe('ATTENDANCE_HAS_APPROVED_LEAVE');
    const mine = await w.as(student).get('/leave-requests/mine').expect(200);
    expect(mine.body.data).toMatchObject([{ id, status: 'approved', reviewNote: 'หายไว ๆ' }]);
    expect(errorCode(await send(student, c.sessions))).toBe('LEAVE_REQUEST_DUPLICATE');
  });

  it('ไม่อนุมัติแล้วยื่นใหม่ได้ ใบเก่ากลับมาอนุมัติซ้อนไม่ได้', async () => {
    const student = await w.student('ยื่น รอบสอง');
    const c = await course([student]);
    const first = (await send(student, c.sessions).expect(201)).body.data.id as string;
    await review(teacher, first, { decision: 'rejected', reviewNote: 'รูปไม่ชัด' }).expect(200);
    expect(await w.rows('attendance', { session_id: c.sessions[0] })).toEqual([]);
    const second = (await send(student, c.sessions).expect(201)).body.data.id as string;
    expect(errorCode(await review(teacher, first, { decision: 'approved' }))).toBe('LEAVE_REQUEST_DUPLICATE');
    await review(teacher, second, { decision: 'approved' }).expect(200);
    expect((await requests(student)).map((r) => r.status).sort()).toEqual(['approved', 'rejected']);
  });

  it('มาเรียนแล้วต้องยืนยันก่อนเปลี่ยนเป็นลา', async () => {
    const student = await w.student('มาเรียน แล้วลา');
    const c = await course([student], 2);
    const id = (await send(student, [c.sessions[0]]).expect(201)).body.data.id as string;
    for (const session of c.sessions) await w.as(teacher).patch(`/sessions/${session}/attendance/${student.code}`).send({ status: 'late' }).expect(200);
    expect(errorCode(await send(student, [c.sessions[1]]))).toBe('ALREADY_CHECKED_IN');
    expect((await w.as(student).get('/leave-requests/sessions')).body.data).toEqual([]);
    const [open] = (await w.as(teacher).get('/leave-requests/pending')).body.data.filter((r: { id: string }) => r.id === id);
    expect(open.checkIn).toMatchObject({ status: 'late' });
    expect(errorCode(await review(teacher, id, { decision: 'approved' }))).toBe('ALREADY_CHECKED_IN');
    await review(teacher, id, { decision: 'approved', replaceCheckIn: true }).expect(200);
    const [row] = await w.rows('attendance', { session_id: c.sessions[0], student_id: student.id });
    expect(row).toMatchObject({ status: 'leave' });
  });

  it('อนุมัติกับไม่อนุมัติพร้อมกัน ผลใบลากับเช็กชื่อต้องตรงกัน', async () => {
    const student = await w.student('ตรวจ พร้อมกัน');
    const c = await course([student]);
    const id = (await send(student, c.sessions).expect(201)).body.data.id as string;
    await Promise.all([review(teacher, id, { decision: 'approved' }), review(teacher, id, { decision: 'rejected' })]);
    const [request] = await requests(student);
    expect(await w.rows('attendance', { session_id: c.sessions[0] })).toHaveLength(request.status === 'approved' ? 1 : 0);
    expect(errorCode(await review(teacher, id, { decision: 'maybe' }))).toBe('BAD_REQUEST');
    await review(teacher, 'abc', { decision: 'approved' }).expect(404);
  });

  it('นักศึกษาออกจากวิชาหรือวิชาถูกลบ ใบลาไม่ทำให้หน้าไหนพัง', async () => {
    const student = await w.student('ออก จากวิชา');
    const c = await course([student]);
    const id = (await send(student, c.sessions).expect(201)).body.data.id as string;
    await w.as(teacher).delete(`/courses/${c.id}/students/${student.code}`).expect(200);
    const listed = async (who: Person, path: string) => (await w.as(who).get(path).expect(200)).body.data.map((r: { id: string }) => r.id);
    expect(await listed(student, '/leave-requests/mine')).toEqual([id]);
    expect(await listed(teacher, '/leave-requests/review')).toContain(id);
    await review(teacher, id, { decision: 'rejected' }).expect(200);

    await w.as(teacher).delete(`/courses/${c.id}`).expect(200);
    expect(await listed(student, '/leave-requests/mine')).toEqual([]);
    expect(await w.rows('leave_attachments', { leave_request_id: id })).toEqual([]);
    expect(await w.sweepFiles('leave-evidence', [student.id])).toBe(1);
  });

  it('อ่านร่างเกินสิบครั้งต่อนาทีต้องรอ', async () => {
    const student = await w.student('อ่าน รัวมาก');
    const c = await course([student]);
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await attach(student, '/leave-requests/preview', { sessionId: c.sessions[0] }, png(paper(student.name)), 'image/png', 'a.png')).status);
    expect(codes).toEqual([...new Array(10).fill(200), 429]);
    w.goto(w.day, '07:02');
    await attach(student, '/leave-requests/preview', { sessionId: c.sessions[0] }).expect(200);
  });
});
