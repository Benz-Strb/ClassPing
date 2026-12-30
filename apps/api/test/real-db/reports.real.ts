import ExcelJS from 'exceljs';
import { addDays, weekdayOf } from '../../src/sessions/plan-day.js';
import { pdf } from './services.js';
import { errorCode, World, type Person } from './world.js';

const w = new World();
let admin: Person;
let teacher: Person;
let other: Person;
let early: Person;
let absent: Person;
let away: Person;
const ghost = w.studentCode();
let course: string;
let room: string;
let days: string[];
let sessions: string[];

beforeAll(async () => {
  const email = `zzt.${w.run.toLowerCase()}.admin@dpu.ac.th`;
  await w.open([email]);
  [admin, teacher, other, early, absent, away, room] = await Promise.all([
    w.person(email, 'แอดมินทดสอบ'), w.teacher(), w.teacher('other'),
    w.student('=กมล มาเรียน'), w.student('ขวัญ ขาดเรียน'), w.student('คม ลาป่วย'), w.room('R'),
  ]);

  // สี่คาบติดกันสี่วัน คาบที่สามไม่มีผลของใครเลย คาบที่สี่ยังไม่ถึง
  w.goto(w.day, '07:00');
  days = [0, 1, 2, 3].map((n) => addDays(w.day, n));
  course = (await w.as(teacher).post('/courses').send({ code: w.code('R'), name: 'วิชารายงาน', section: '1' }).expect(201)).body.data.id;
  await w.as(teacher).post(`/courses/${course}/students`).send({ codes: [early, absent, away].map((p) => p.code).join(' ') + ` ${ghost}` }).expect(201);
  for (const day of days) {
    await w.as(teacher).post(`/courses/${course}/schedules`).send({ weekday: weekdayOf(day), startTime: '09:00', endTime: '12:00', roomId: room }).expect(201);
  }
  const rows = await w.rows<{ id: string; on_date: string }>('sessions', { course_id: course });
  sessions = days.map((day) => rows.find((r) => r.on_date === day)!.id);

  // คนแรกมาแล้วสาย คนที่สองขาดหนึ่ง คนที่สามลาทั้งวันแรกและคาบที่ยังไม่ถึง
  const mark = (n: number, person: Person, status: string) =>
    w.as(teacher).patch(`/sessions/${sessions[n]}/attendance/${person.code}`).send({ status }).expect(200);
  const leave = await w.as(away).post('/leave-requests').field('sessionIds', JSON.stringify([sessions[0], sessions[3]])).field('reason', 'ไข้, "หวัดใหญ่"')
    .attach('evidence', pdf({ text: ['ใบรับรองแพทย์', 'นายคม ลาป่วย', 'ควรหยุดพัก 1 วัน'] }), { filename: 'a.pdf', contentType: 'application/pdf' }).expect(201);
  for (const id of leave.body.data.requestIds) await w.as(teacher).post(`/leave-requests/${id}/review`).send({ decision: 'approved' }).expect(200);
  w.goto(days[0], '09:30');
  await mark(0, early, 'present');
  w.goto(days[1], '09:30');
  await mark(1, early, 'late');
  const seen = new Date(w.clock.now!.getTime() - 5 * 60_000).toISOString();
  await w.db.from('attendance').update({ first_seen_at: seen, updated_by: null }).eq('session_id', sessions[1]).eq('student_id', early.id);
  await w.db.from('door_trips').insert({
    session_id: sessions[1], student_id: early.id, status: 'confirmed', back_by: 'front',
    out_at: new Date(Date.parse(seen) + 10 * 60_000).toISOString(), back_at: new Date(Date.parse(seen) + 32.5 * 60_000).toISOString(),
  });
  w.goto(days[2], '20:00');
});
afterAll(() => w.close());

const report = async (query = '', who = teacher) => (await w.as(who).get(`/courses/${course}/reports/attendance${query}`).expect(200)).body.data;
const file = (format: string, query = '', who = teacher) =>
  w.as(who).get(`/courses/${course}/reports/attendance/${format}${query}`).buffer(true)
    .parse((res, done) => {
      const parts: Buffer[] = [];
      res.on('data', (part: Buffer) => parts.push(part));
      res.on('end', () => done(null, Buffer.concat(parts)));
    });

describe('รายงานของวิชา', () => {
  it('นับตามผลที่บันทึก ขาดเมื่อหมดเวลา ไม่นับคาบที่ไม่มีผลและคาบที่ยังไม่ถึง', async () => {
    const data = await report();
    expect(data.summary).toMatchObject({ totalSessions: 3, totalStudents: 4, counts: { present: 1, late: 1, leave: 1, pending: 0 } });
    const of = (code: string) => data.students.find((s: { studentCode: string }) => s.studentCode === code);
    expect(of(early.code)).toMatchObject({ fullName: early.name, counts: { present: 1, late: 1, absent: 0, total: 2 }, attendanceRate: 100, outOfRoomSeconds: 1350 });
    expect(of(absent.code).counts).toMatchObject({ absent: 2, total: 2 });
    expect(of(away.code).counts).toMatchObject({ leave: 1, absent: 1, total: 2 });
    expect(of(ghost)).toMatchObject({ fullName: null, userId: null });
    expect(of(early.code).sessions.map((s: { status: string }) => s.status)).toEqual(['present', 'late', 'unrecorded', 'unrecorded']);
  });

  it('จำนวนตรงกับหน้าเช็กชื่อของแต่ละคาบ', async () => {
    const data = await report();
    for (const n of [0, 1]) {
      const { rows } = (await w.as(teacher).get(`/sessions/${sessions[n]}/attendance`).expect(200)).body.data;
      const shown = rows.map((r: { studentCode: string; status: string | null; absentByTime: boolean }) => [r.studentCode, r.status ?? (r.absentByTime ? 'absent' : 'unrecorded')]);
      const reported = data.students.map((s: { studentCode: string; sessions: { status: string }[] }) => [s.studentCode, s.sessions[n].status]);
      expect(reported.sort()).toEqual(shown.sort());
    }
  });

  it('กรองวัน คาบ ประเภท และคนได้ ค่าผิดบอกทันที', async () => {
    expect((await report(`?startDate=${days[1]}&endDate=${days[1]}`)).sessions.map((s: { sessionId: string }) => s.sessionId)).toEqual([sessions[1]]);
    expect((await report(`?sessionId=${sessions[0]}`)).summary.totalSessions).toBe(1);
    expect((await report('?kind=exam')).sessions).toEqual([]);
    expect((await report(`?studentCode=${early.code}`)).students).toHaveLength(1);
    for (const query of [`?startDate=${days[1]}&endDate=${days[0]}`, '?sessionId=abc', '?startDate=2026-02-30']) {
      expect(errorCode(await w.as(teacher).get(`/courses/${course}/reports/attendance${query}`))).toBe('BAD_REQUEST');
    }
  });

  it('อาจารย์คนอื่นและนักศึกษาเปิดไม่ได้ทุกแบบ', async () => {
    for (const path of ['', '/preview', '/xlsx', '/pdf', '/csv']) {
      const url = `/courses/${course}/reports/attendance${path}`;
      expect(errorCode(await w.as(other).get(url))).toBe('COURSE_NOT_FOUND');
      await w.as(early).get(url).expect(403);
    }
  });

  it('คาบที่ลบหายจากรายงาน กู้คืนแล้วผลเดิมกลับมา', async () => {
    const [{ schedule_id }] = await w.rows<{ schedule_id: string }>('sessions', { id: sessions[1] });
    const path = `/schedules/${schedule_id}/overrides/${days[1]}`;
    const before = await report();
    w.goto(days[1], '08:00');
    await w.as(teacher).put(path).send({ cancelled: true }).expect(200);
    w.goto(days[2], '20:00');
    expect((await report()).sessions.map((s: { sessionId: string }) => s.sessionId)).not.toContain(sessions[1]);
    w.goto(days[1], '08:00');
    await w.as(teacher).delete(path).expect(200);
    w.goto(days[2], '20:00');
    // คาบเดิมกลับมา ไม่ใช่คาบใหม่ที่ว่างเปล่า
    const after = await report();
    const counts = (r: typeof before) => r.students.map((s: { counts: object; outOfRoomSeconds: number }) => [s.counts, s.outOfRoomSeconds]);
    expect(counts(after)).toEqual(counts(before));
    expect(after.sessions[1].sessionId).toBe(sessions[1]);
  });
});

describe('ไฟล์ส่งออก', () => {
  it('CSV มีครบทุกคน ชื่อที่ขึ้นต้นด้วย = ไม่กลายเป็นสูตร', async () => {
    const { body, headers } = await file('csv').expect(200);
    expect(headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(decodeURIComponent(headers['content-disposition'])).toContain(w.code('R'));
    const lines = body.toString('utf8').replace('\uFEFF', '').split('\r\n');
    expect(lines[0]).toBe('ลำดับ,รหัสนักศึกษา,ชื่อ-นามสกุล,มา,สาย,ขาด,ลา,รอตรวจ,เข้า (ครั้ง),ครั้งที่มีผล,อัตรา (%)');
    const line = (code: string) => lines.find((l: string) => l.includes(code))!.split(',').slice(1).join(',');
    expect(line(early.code)).toBe(`${early.code},'=กมล มาเรียน,1,1,0,0,0,2,2,100`);
    expect(line(absent.code)).toBe(`${absent.code},ขวัญ ขาดเรียน,0,0,2,0,0,0,2,0`);
    expect(line(ghost)).toContain(`${ghost},-,`);
  });

  it('Excel เปิดได้ครบทุกแผ่น ตัวเลขตรงกับรายงาน', async () => {
    const { body } = await file('xlsx', '?extra=out,late,seen,source,reason').expect(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(body);
    expect(book.worksheets.map((s) => s.name)).toEqual(['สรุป', 'รายคน', 'รายคาบ', 'ตารางเช็กชื่อ', 'รายครั้ง']);
    const log: string[][] = [];
    book.getWorksheet('รายครั้ง')!.eachRow((row) => log.push((row.values as unknown[]).slice(1).map(String)));
    const late = log.find((row) => row.includes(early.code) && row.includes('สาย'))!;
    expect(late).toEqual(expect.arrayContaining(['09:25', '25', '22', 'กล้อง']));
    const left = log.find((row) => row.includes(away.code) && row.includes('ลา'))!;
    expect(left).toEqual(expect.arrayContaining(['ใบลา', 'ไข้, "หวัดใหญ่"']));
  });

  it('PDF เปิดได้ และตัวอย่างบนเว็บมีข้อมูลชุดเดียวกัน', async () => {
    const { body } = await file('pdf').expect(200);
    expect(body.subarray(0, 5).toString()).toBe('%PDF-');
    const { body: seen } = await w.as(teacher).get(`/courses/${course}/reports/attendance/preview?format=pdf`).expect(200);
    expect(seen.data).toMatchObject({ students: 4, sessions: 3 });
    expect(body.toString('latin1').match(/\/Type \/Page\b(?!s)/g)).toHaveLength(seen.data.pageCount);
  });

  it('แอดมินไม่เห็นเหตุผลการลา', async () => {
    const reason = async (who: Person) => (await file('csv', '?parts=log&extra=reason,source', who).expect(200)).body.toString('utf8');
    expect(await reason(teacher)).toContain('หวัดใหญ่');
    const seen = await reason(admin);
    expect(seen).not.toContain('หวัดใหญ่');
    expect(seen).toContain('ใบลา');
  });

  it('เลือกเฉพาะคนที่ขาดบ่อย ห้อง วัน และผลได้', async () => {
    const codes = async (query: string) => {
      const { body } = await file('csv', query).expect(200);
      return body.toString('utf8').match(/99\d{6}/g) ?? [];
    };
    expect(await codes('?minAbsent=2')).toEqual([absent.code, ghost].sort());
    expect(await codes('?rateBelow=60&rateFrom=1')).toEqual([away.code]);
    expect(await codes('?minOut=22')).toEqual([early.code]);
    expect(await codes('?parts=log&results=leave')).toEqual([away.code]);
    expect(await codes(`?parts=log&days=${weekdayOf(days[1])}&results=late`)).toEqual([early.code]);
    expect(await codes(`?parts=log&rooms=${encodeURIComponent('ห้องที่ไม่มี, จริง')}`)).toEqual([]);
  });
});

describe('ฝั่งนักศึกษา', () => {
  it('เห็นเฉพาะผลของตัวเอง ตรงกับรายงานของอาจารย์', async () => {
    const { body } = await w.as(away).get('/me/reports/attendance').expect(200);
    expect(body.data.courses).toMatchObject([{ course: { id: course }, counts: { leave: 1, absent: 1, total: 2 }, attendanceRate: 50 }]);
    const one = await w.as(away).get(`/me/reports/attendance/${course}`).expect(200);
    expect(JSON.stringify(one.body)).not.toContain(early.code);
    const mine = (await report()).students.find((s: { studentCode: string }) => s.studentCode === away.code);
    expect(one.body.data.student?.counts ?? one.body.data.counts).toEqual(mine.counts);
    expect((await w.as(other).get('/me/reports/attendance')).status).toBe(403);
  });

  it('วิชาที่ไม่ได้เรียนเปิดไม่ได้', async () => {
    const stranger = await w.student('ไม่ได้ ลงเรียน');
    expect((await w.as(stranger).get('/me/reports/attendance').expect(200)).body.data.courses).toEqual([]);
    expect((await w.as(stranger).get(`/me/reports/attendance/${course}`)).status).toBe(404);
    expect((await w.as(stranger).get('/me/studies').expect(200)).body.data).toMatchObject({ courses: [], sessions: [] });
  });

  it('ตารางเรียนของสัปดาห์มีผลของตัวเองติดมาด้วย', async () => {
    const { data } = (await w.as(early).get('/me/studies').expect(200)).body;
    const found = data.sessions.filter((s: { courseId: string; onDate: string }) => s.courseId === course && days.includes(s.onDate));
    const inWeek = days.filter((day) => day >= data.from && day <= data.to);
    expect(found.map((s: { onDate: string }) => s.onDate)).toEqual(inWeek);
    const by = Object.fromEntries(found.map((s: { id: string; attendance: { status: string } | null }) => [s.id, s.attendance?.status ?? null]));
    if (inWeek.includes(days[1])) expect(by[sessions[1]]).toBe('late');
    expect(by[sessions[2]]).toBeNull();
    expect(JSON.stringify(data)).not.toContain(absent.code);
  });
});

describe('สิทธิ์สอบเมื่อขาดและลาเกินที่ตั้งไว้', () => {
  // ลา 1 ขาด 1 = away · ขาด 2 = absent กับ ghost · คนแรกมาครบ
  const setLimit = (maxMissed: number | null) =>
    w.as(teacher).put(`/courses/${course}/rules`).send({ lateAfterMin: 15, absentAfterMin: null, outOfRoomLimitMin: 15, maxMissed }).expect(200);
  const rights = async () => (await w.as(teacher).get(`/courses/${course}/reports/exam-rights`).expect(200)).body.data;
  const lost = async () => (await rights()).exams.map((exam: { students: { studentCode: string }[] }) => exam.students.map((s) => s.studentCode).sort());
  const missedOf = async (query = '') => Object.fromEntries((await report(query)).students.map((s: { studentCode: string; missed: object }) => [s.studentCode, s.missed]));
  let exam: string;

  beforeAll(async () => {
    const { body } = await w.as(teacher).post(`/courses/${course}/exams`).send({
      title: 'กลางภาค', date: addDays(w.day, 5), start: '09:00', end: '11:00', roomId: room,
      lateAfterMin: 10, absentAfterMin: 30, outOfRoomLimitMin: 5, proctorIds: [],
    }).expect(201);
    exam = body.data.id;
  });

  it('ยังไม่ตั้งไม่มีใครหมดสิทธิ์', async () => {
    expect(await rights()).toEqual({ max: null, exams: [] });
    expect(await missedOf()).toMatchObject({ [away.code]: null });
  });

  it('เกินจึงหมดสิทธิ์ ครบพอดียังสอบได้ และนักศึกษาเห็นของตัวเอง', async () => {
    await setLimit(2);
    expect(await lost()).toEqual([[]]);
    await setLimit(1);
    expect(await rights()).toMatchObject({ max: 1, exams: [{ sessionId: exam }] });
    expect(await lost()).toEqual([[away.code, absent.code, ghost].sort()]);
    for (const query of ['', `?startDate=${days[1]}`, '?kind=exam', '?kind=class']) {
      expect(await missedOf(query)).toEqual({ [early.code]: { count: 0, max: 1 }, [absent.code]: { count: 2, max: 1 }, [away.code]: { count: 2, max: 1 }, [ghost]: { count: 2, max: 1 } });
    }
    expect((await w.as(away).get('/me/reports/attendance').expect(200)).body.data.courses[0].missed).toEqual({ count: 2, max: 1 });
    expect((await w.as(away).get(`/me/reports/attendance/${course}`).expect(200)).body.data.student.missed).toEqual({ count: 2, max: 1 });
    expect((await file('csv').expect(200)).body.toString('utf8')).toMatch(new RegExp(`${away.code},.*,2,หมดสิทธิ์`));
    expect(errorCode(await w.as(other).get(`/courses/${course}/reports/exam-rights`))).toBe('COURSE_NOT_FOUND');
    await w.as(away).get(`/courses/${course}/reports/exam-rights`).expect(403);
  });

  it('อาจารย์แก้ผลแล้วสิทธิ์กลับมาเอง', async () => {
    await w.as(teacher).patch(`/sessions/${sessions[1]}/attendance/${absent.code}`).send({ status: 'late' }).expect(200);
    expect(await lost()).toEqual([[away.code, ghost].sort()]);
    expect((await missedOf())[absent.code]).toEqual({ count: 1, max: 1 });
  });

  it('ใบลาในคาบที่กล้องไม่ได้ทำงานยังไม่นับ มีผลของคนอื่นแล้วจึงนับ', async () => {
    const counts = async () => { const all = await missedOf(); return [early.code, absent.code, away.code, ghost].map((code) => all[code].count); };
    w.goto(days[3], '20:00');
    expect((await report()).students.find((s: { studentCode: string }) => s.studentCode === away.code).sessions[3].status).toBe('leave');
    expect(await counts()).toEqual([0, 1, 2, 2]);
    await w.as(teacher).patch(`/sessions/${sessions[3]}/attendance/${early.code}`).send({ status: 'present' }).expect(200);
    expect(await counts()).toEqual([0, 2, 3, 3]);
    w.goto(days[2], '20:00');
  });
});

it('ผลเช็กชื่อเกินพันแถวนับครบ', async () => {
  const many = await Promise.all(Array.from({ length: 13 }, (_, n) => w.student(`คนที่ ${n}`)));
  w.goto(days[2], '20:00');
  const made = await w.as(teacher).post('/courses').send({ code: w.code('BIG'), name: 'วิชาข้อมูลเยอะ', section: '1' }).expect(201);
  const id = made.body.data.id as string;
  await w.as(teacher).post(`/courses/${id}/students`).send({ codes: many.map((p) => p.code).join(' ') }).expect(201);
  // ย้อนหลังแปดสิบวัน รวม 1,040 แถว
  const past = Array.from({ length: 80 }, (_, n) => {
    const on = addDays(days[2], -n - 1);
    return { course_id: id, room_id: room, kind: 'class', on_date: on, starts_at: `${on}T06:00:00Z`, ends_at: `${on}T07:00:00Z` };
  });
  const saved = await w.db.from('sessions').insert(past).select('id');
  expect(saved.error).toBeNull();
  await w.db.from('enrollments').update({ added_at: '2020-01-01T00:00:00Z' }).eq('course_id', id);
  const rows = saved.data!.flatMap((s) => many.map((p) => ({ session_id: s.id, student_id: p.id, status: 'present' })));
  expect((await w.db.from('attendance').insert(rows)).error).toBeNull();

  const { body } = await w.as(teacher).get(`/courses/${id}/reports/attendance`).expect(200);
  expect(body.data.summary).toMatchObject({ totalSessions: 80, counts: { present: 1040, absent: 0, total: 1040 }, attendanceRate: 100 });
  const { body: csv } = await w.as(teacher).get(`/courses/${id}/reports/attendance/preview?format=csv&parts=log`).expect(200);
  expect(csv.data.rows).toBe(1040);
});
