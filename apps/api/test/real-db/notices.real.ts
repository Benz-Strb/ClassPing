import { randomUUID } from 'node:crypto';
import type { AppConfig } from '../../src/config/config.js';
import { RosterService } from '../../src/courses/roster.service.js';
import type { ExpoPush, Outcome, PushMessage } from '../../src/notices/expo-push.js';
import { LiveSignal } from '../../src/notices/live-signal.js';
import { NoticeSender } from '../../src/notices/notice-sender.js';
import { NoticesRepo, type Job } from '../../src/notices/notices.repo.js';
import { addDays, toInstant } from '../../src/sessions/plan-day.js';
import { World, type Person } from './world.js';

const w = new World();
let teacher: Person;
let anna: Person;
let bo: Person;
let repo: NoticesRepo;

beforeAll(async () => {
  await w.open();
  [teacher, anna, bo] = await Promise.all([w.teacher(), w.student('แอนนา ทดสอบ'), w.student('โบ ทดสอบ')]);
  repo = new NoticesRepo(w.db);
});
afterAll(() => w.close());

const phone = () => `ExponentPushToken[${randomUUID().replaceAll('-', '')}]`;
const at = (time: string, date = w.day) => toInstant(date, time).toISOString();

// ตัวส่งจริง แต่ไม่ยิงไปที่ Expo และทำเฉพาะงานของเทสต์ ไม่หยิบงานของคนอื่น
async function deliver(jobs: Job[]) {
  const sent: PushMessage[] = [];
  const push = { send: async (messages: PushMessage[]) => { sent.push(...messages); return messages.map((): Outcome => 'ok'); }, deadTokens: async () => [] };
  const sender = new NoticeSender(repo, push as unknown as ExpoPush, { tell: async () => {} } as unknown as LiveSignal, w.app.get(RosterService, { strict: false }), () => w.clock.now ?? new Date());
  await sender.handle(jobs.map((job) => ({ ...job, tries: 1 })));
  return sent;
}

type Waiting = Job & { key: string; send_at: string };
// ฝากงานหลังตอบอาจารย์ไปแล้ว ต้องรอให้ลงฐานข้อมูล
const jobsOf = async (field: 'courseId' | 'studentId', id: string, count = 1) => {
  let found: Waiting[] = [];
  await vi.waitFor(async () => {
    found = await w.rows<Waiting>('notice_jobs', { [`payload->>${field}`]: id }, 'id, key, kind, payload, tries, send_at');
    expect(found).toHaveLength(count);
  }, { timeout: 10_000, interval: 200 });
  return found;
};
const notices = async (person: Person, lang = 'th') =>
  (await w.as(person).get(`/me/notices?lang=${lang}`).expect(200)).body.data as { id: string; title: string; body: string; at: string; seen: boolean; courseId: string | null }[];

async function course(label: string, students: Person[]) {
  w.goto(w.day, '07:30');
  const [room, other, made] = await Promise.all([
    w.room(`${label}1`), w.room(`${label}2`),
    w.as(teacher).post('/courses').send({ code: w.code(label), name: 'วิชาแจ้งเตือน', section: '1' }).expect(201),
  ]);
  const id = made.body.data.id as string;
  await w.as(teacher).post(`/courses/${id}/students`).send({ codes: students.map((s) => s.code).join(' ') }).expect(201);
  const schedule = await w.as(teacher).post(`/courses/${id}/schedules`).send({ weekday: w.weekday, startTime: '09:00', endTime: '12:00', roomId: room }).expect(201);
  return { id, code: w.code(label), room, other, schedule: schedule.body.data.id as string };
}

describe('คาบเรียนเปลี่ยน', () => {
  it('แก้สองครั้งเป็นงานเดียว ส่งสภาพล่าสุดให้ทุกคนในวิชา แก้กลับแล้วไม่ส่ง', async () => {
    const c = await course('N1', [anna, bo]);
    const [annaPhone, boPhone] = [phone(), phone()];
    await w.as(anna).put('/me/push-device').send({ token: annaPhone, language: 'th' }).expect(200);
    await w.as(bo).put('/me/push-device').send({ token: boPhone, language: 'en' }).expect(200);

    const url = `/schedules/${c.schedule}/overrides/${w.day}`;
    await w.as(teacher).put(url).send({ cancelled: true }).expect(200);
    await jobsOf('courseId', c.id);
    w.goto(w.day, '07:32');
    await w.as(teacher).put(url).send({ startTime: '13:00', endTime: '16:00', roomId: c.other }).expect(200);
    await vi.waitFor(async () => expect(Date.parse((await jobsOf('courseId', c.id))[0].send_at)).toBe(Date.parse(at('07:32')) + 1000), { timeout: 10_000 });
    const [job] = await jobsOf('courseId', c.id);
    expect(job).toMatchObject({ kind: 'class', payload: { before: { start: '09:00', end: '12:00', roomId: c.room } } });

    const sent = await deliver([job]);
    expect(new Map(sent.map((message) => [message.to, message.title]))).toEqual(new Map([
      [annaPhone, `${c.code} เปลี่ยนเวลาและห้อง`], [boPhone, `${c.code} time and room changed`],
    ]));
    expect(await w.rows('notice_jobs', { 'payload->>courseId': c.id })).toEqual([]);
    expect((await notices(anna))[0]).toMatchObject({ title: `${c.code} เปลี่ยนเวลาและห้อง`, body: sent.find(({ to }) => to === annaPhone)!.body, courseId: c.id, seen: false });

    await w.as(teacher).put(url).send({ startTime: '13:00', endTime: '16:00', roomId: c.other }).expect(200);
    expect(await deliver(await jobsOf('courseId', c.id))).toEqual([]);
  });
});

describe('คาบสอบ', () => {
  it('เพิ่ม เตือนก่อนสอบหนึ่งวัน และยกเลิก', async () => {
    const c = await course('N2', [anna]);
    const day = addDays(w.day, 1);
    const made = await w.as(teacher).post(`/courses/${c.id}/exams`).send({
      title: 'กลางภาค', date: day, start: '09:00', end: '11:00', roomId: c.room, lateAfterMin: 15, absentAfterMin: null, outOfRoomLimitMin: 15, proctorIds: [], replaceClasses: true,
    }).expect(201);
    const id = made.body.data.id as string;
    await deliver(await jobsOf('courseId', c.id));

    // คิวจริงมีคาบสอบของคนอื่นด้วย จึงดูว่าหาเจอ แล้วส่งเฉพาะของเทสต์
    expect(await repo.examsOn(day)).toContainEqual({ id, courseId: c.id });
    w.goto(w.day, '18:00');
    await repo.queue(`exam_tomorrow:${id}`, 'exam_tomorrow', { examId: id, courseId: c.id, date: day, at: at('18:00') }, new Date(at('18:00')));
    await deliver(await jobsOf('courseId', c.id));

    w.goto(w.day, '18:30');
    await w.as(teacher).delete(`/exams/${id}`).expect(200);
    await deliver(await jobsOf('courseId', c.id));
    const mine = (await notices(anna)).filter((notice) => notice.courseId === c.id);
    expect(mine.map(({ title }) => title)).toEqual([`${c.code} ยกเลิกสอบ`, expect.stringContaining(c.code), `${c.code} มีสอบ`]);
    expect(new Set(mine.map(({ title }) => title)).size).toBe(3);
  });
});

describe('ใบลาและเช็กชื่อ', () => {
  it('ใบลาที่ตรวจติดกันรวมเป็นข้อความเดียว', async () => {
    const student = await w.student('ลา สองคาบ');
    const courses = [await course('N3', [student]), await course('N4', [student])];
    const saved = await Promise.all(courses.map(async (c) => {
      const [session] = await w.rows<{ id: string }>('sessions', { course_id: c.id });
      const { data, error } = await w.db.from('leave_requests').insert({ student_id: student.id, session_id: session.id, reason: 'ป่วย' }).select('id').single();
      if (error) throw new Error(error.message);
      return data.id as string;
    }));
    for (const id of saved) {
      await w.as(teacher).post(`/leave-requests/${id}/review`).send({ decision: 'approved' }).expect(200);
      await jobsOf('studentId', student.id);
    }
    await vi.waitFor(async () => expect((await jobsOf('studentId', student.id))[0].payload).toMatchObject({ ids: saved }), { timeout: 10_000 });
    await deliver(await jobsOf('studentId', student.id));
    const [notice, ...rest] = await notices(student);
    expect(rest).toEqual([]);
    for (const c of courses) expect(notice.body).toContain(c.code);
  });

  it('อาจารย์ยืนยันหน้าระหว่างคาบ บอกเจ้าตัว ปิดเรื่องไว้ก็ไม่เด้งแต่ยังอยู่ในรายการ', async () => {
    const c = await course('N5', [anna, bo]);
    const [{ id: session }] = await w.rows<{ id: string }>('sessions', { course_id: c.id });
    const seen = [anna, bo].map((person) => ({ session_id: session, student_id: person.id, status: 'pending', first_seen_at: at('09:03'), confidence: 0.42 }));
    const { error } = await w.db.from('attendance').insert(seen);
    if (error) throw new Error(error.message);
    await w.as(bo).put('/me/notices/settings').send({ off: ['checkin'] }).expect(200);
    const annaPhone = phone();
    await w.as(anna).put('/me/push-device').send({ token: annaPhone, language: 'th' }).expect(200);
    await w.as(bo).put('/me/push-device').send({ token: phone(), language: 'th' }).expect(200);

    w.goto(w.day, '09:30');
    for (const person of [anna, bo]) await w.as(teacher).post(`/sessions/${session}/attendance/${person.code}/review`).send({ action: 'confirm' }).expect(200);
    const sent = await deliver(await jobsOf('courseId', c.id, 2));
    expect(sent.filter(({ to }) => to === annaPhone)).toMatchObject([{ title: 'เช็กชื่อแล้ว', body: `${c.code} เข้าเรียน 09:03 น.` }]);
    expect(new Set(sent.map(({ data }) => data.id))).toHaveLength(1);
    expect((await notices(bo))[0]).toMatchObject({ title: 'เช็กชื่อแล้ว', courseId: c.id });
    expect((await w.as(bo).get('/me/notices/settings').expect(200)).body.data).toEqual({ off: ['checkin'] });
  });
});

describe('รายการและเครื่องของนักศึกษา', () => {
  it('เห็นเฉพาะของตัวเอง อ่านแล้วจุดหาย เรื่องที่เข้ามาทีหลังยังใหม่', async () => {
    const [mine, friend] = await Promise.all([w.student('ของ ฉัน'), w.student('ของ เพื่อน')]);
    const add = (key: string, time: string) => repo.add([{ userId: mine.id, key, courseId: null, data: { kind: 'leave', codes: [key] } }], new Date(at(time)));
    const unread = async (person: Person) => (await w.as(person).get('/me/notices/unread').expect(200)).body.data.unread;
    expect(await unread(mine)).toBe(false);
    await add('CE101', '10:00');
    const [first] = await notices(mine);
    await add('CE102', '10:01');
    // ส่งซ้ำแล้วไม่ขึ้นสองรายการ
    await add('CE102', '10:02');
    expect(await unread(mine)).toBe(true);
    await w.as(mine).post('/me/notices/seen').send({ until: first.at }).expect(201);
    const list = await notices(mine);
    expect(list.map(({ seen }) => seen)).toEqual([false, true]);
    await w.as(mine).post('/me/notices/seen').send({ until: list[0].at }).expect(201);
    expect(await unread(mine)).toBe(false);
    expect(await notices(friend)).toEqual([]);
    await w.as(teacher).get('/me/notices').expect(403);
  });

  it('เครื่องเดียวสลับคน login เป็นของคนล่าสุด คนเก่าออกจากระบบทีหลังไม่ลบของคนใหม่', async () => {
    const [first, second] = await Promise.all([w.student('คน แรก'), w.student('คน หลัง')]);
    const token = phone();
    const owner = async () => (await w.rows<{ user_id: string }>('push_devices', { token })).map((row) => row.user_id);
    for (const person of [first, second]) await w.as(person).put('/me/push-device').send({ token, language: 'th' }).expect(200);
    expect(await owner()).toEqual([second.id]);
    await w.as(first).delete('/me/push-device').send({ token }).expect(200);
    expect(await owner()).toEqual([second.id]);
    await w.as(second).delete('/me/push-device').send({ token }).expect(200);
    expect(await owner()).toEqual([]);
  });

  it('คนหนึ่งเก็บไว้ 5 เครื่องล่าสุด', async () => {
    const student = await w.student('หลาย เครื่อง');
    const phones = Array.from({ length: 6 }, phone);
    for (const token of phones) await w.as(student).put('/me/push-device').send({ token, language: 'th' }).expect(200);
    const kept = await w.rows<{ token: string }>('push_devices', { user_id: student.id });
    expect(kept.map(({ token }) => token).sort()).toEqual(phones.slice(1).sort());
  });
});

it('ฐานข้อมูลไม่ตอบว่าผิดเลยตลอดชุดนี้', () => expect(w.takeDbErrors()).toEqual([]));

it('แอปที่เปิดอยู่ได้สัญญาณสดของตัวเอง ไม่มีเนื้อหา และคนอื่นไม่ได้', async () => {
  const { SUPABASE_URL: supabaseUrl = '', SUPABASE_SERVICE_ROLE_KEY: supabaseServiceRoleKey = '' } = process.env;
  const got: [string, unknown][] = [];
  const listen = (person: Person) => new Promise((ready) => {
    w.db.channel(`notices-${person.id}`)
      .on('broadcast', { event: 'new' }, ({ payload }) => got.push([person.name, payload]))
      .subscribe((status) => { if (status === 'SUBSCRIBED') ready(true); });
  });
  await Promise.all([listen(anna), listen(bo)]);
  await new LiveSignal({ supabaseUrl, supabaseServiceRoleKey } as AppConfig).tell([anna.id]);
  await vi.waitFor(() => expect(got).toHaveLength(1), { timeout: 5_000 });
  await new Promise((done) => setTimeout(done, 500));
  expect(got).toEqual([[anna.name, expect.not.objectContaining({ title: expect.anything() })]]);
  await w.db.removeAllChannels();
}, 20_000);
