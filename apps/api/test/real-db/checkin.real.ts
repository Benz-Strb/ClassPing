import { randomUUID } from 'node:crypto';
import { FrameWorker } from '../../src/attendance/frame.worker.js';
import { faceOf, jpeg } from './services.js';
import { errorCode, World, type Person } from './world.js';

const w = new World();
let teacher: Person;
let other: Person;
// หน้าของคนที่ n คือ FACES + n ไฟล์อื่นรันพร้อมกันอยู่ ต้องไม่ใช้หน้าซ้ำ
const FACES = 100;
let people: Person[];
let guest: Person;

beforeAll(async () => {
  await w.open();
  [teacher, other, guest, ...people] = await Promise.all([
    w.teacher(),
    w.teacher('other'),
    w.enrolled('ไม่อยู่ ในวิชา', FACES + 99),
    ...[0, 1, 2, 3, 4].map((n) => w.enrolled(`นักศึกษา ${'กขคงจ'[n]}`, FACES + n)),
  ]);
  w.app.get(FrameWorker, { strict: false }).start();
});
afterAll(() => w.close());

// วิชา ห้อง กล้อง และคาบใหม่ทุกเทสต์ คาบ 09:00-12:00 สาย 15 นาที ขาด 60 นาที
async function classroom(who = people) {
  w.goto(w.day, '07:00');
  const label = randomUUID().slice(0, 6);
  const [room, made] = await Promise.all([
    w.room(label),
    w.as(teacher).post('/courses').send({ code: w.code(label), name: 'วิชาเช็กชื่อ', section: '1' }).expect(201),
  ]);
  const course = made.body.data.id as string;
  const [front, door] = await Promise.all([
    w.camera(room, 'front'),
    w.camera(room, 'door'),
    w.as(teacher).post(`/courses/${course}/students`).send({ codes: who.map((p) => p.code).join(' ') }).expect(201),
    w.as(teacher).put(`/courses/${course}/rules`).send({ lateAfterMin: 15, absentAfterMin: 60, outOfRoomLimitMin: 15, maxMissed: null }).expect(200),
  ]);
  await w.as(teacher).post(`/courses/${course}/schedules`).send({ weekday: w.weekday, startTime: '09:00', endTime: '12:00', roomId: room }).expect(201);
  const [{ id: session }] = await w.rows<{ id: string }>('sessions', { course_id: course });

  const view = async () => (await w.as(teacher).get(`/sessions/${session}/attendance`).expect(200)).body.data;
  return {
    course, room, session, front, door, view,
    seen: async (person: Person) => (await view()).rows.find((r: { studentCode: string }) => r.studentCode === person.code),
    // กล้องหน้าห้องถ่ายภาพ แล้วรอจนคิวตรวจเสร็จ
    async frame(time: string, faces: object[]) {
      w.goto(w.day, time);
      const before = detected();
      await w.board(front.token).post('/camera/frames').attach('image', jpeg({ faces }), { filename: 'f.jpg', contentType: 'image/jpeg' }).expect(202);
      await vi.waitFor(() => expect(detected()).toBeGreaterThan(before), { timeout: 15_000 });
    },
    async out(time: string, person: Person | null, score = 1) {
      w.goto(w.day, time);
      const faces = person ? [face(people.indexOf(person), score)] : [];
      const res = await w.board(door.token).post('/camera/door').field('direction', 'out')
        .attach('images', jpeg({ faces }), { filename: 'd.jpg', contentType: 'image/jpeg' }).expect(201);
      return res.body.data.trip as string;
    },
    review: (person: Person, body: object) => w.as(teacher).post(`/sessions/${session}/attendance/${person.code}/review`).send(body),
    trip: (id: string, body: object) => w.as(teacher).post(`/sessions/${session}/trips/${id}/review`).send(body),
    rows: () => w.rows<Record<string, unknown>>('attendance', { session_id: session }),
    trips: () => w.rows<{ id: string; student_id: string | null; status: string; back_at: string | null; image_path: string | null }>('door_trips', { session_id: session }),
  };
}

const face = (n: number, score = 1, more: object = {}) => ({ embedding: faceOf(FACES + n, score), ...more });
const detected = () => w.services.calls.filter((c) => c.startsWith('/faces/detect')).length;
const until = (check: () => Promise<void>) => vi.waitFor(check, { timeout: 20_000, interval: 300 });

describe('กล้องหน้าห้องเช็กชื่อ', () => {
  it('มา สาย ขาด ไม่แน่ใจ และคนแปลกหน้า ลงฐานข้อมูลตามเวลาที่เห็น', async () => {
    const c = await classroom();
    await c.frame('08:50', [face(0)]);
    await c.frame('09:20', [face(1), face(2, 0.45), face(99)]);
    await c.frame('10:30', [face(3)]);
    await until(async () => expect(await c.rows()).toHaveLength(4));
    const { rows, unknown, session } = await c.view();
    expect(Object.fromEntries(rows.map((r: { studentCode: string; status: string }) => [r.studentCode, r.status]))).toEqual({
      [people[0].code]: 'present', [people[1].code]: 'late', [people[2].code]: 'pending', [people[3].code]: 'absent', [people[4].code]: null,
    });
    expect(session.recorded).toBe(true);
    expect(rows.find((r: { studentCode: string }) => r.studentCode === people[4].code).absentByTime).toBe(true);
    expect(unknown).toHaveLength(1);
    // รูปที่หน้าเว็บได้ไปต้องเปิดได้จริง
    const picture = await fetch(rows.find((r: { imageUrl: string | null }) => r.imageUrl).imageUrl);
    expect([picture.status, picture.headers.get('content-type')]).toEqual([200, 'image/jpeg']);
    expect(await w.files('captures', c.session)).toHaveLength(5);
  });

  it('กรอบบนกล้องสดบอกชื่อคนในวิชา หายเมื่อกล้องหยุดส่ง', async () => {
    const c = await classroom();
    await c.frame('09:01', [face(1, 0.45, { bbox: [700, 100, 900, 340] }), face(0), face(99, 1, { bbox: [400, 100, 600, 340] })]);
    const faces = async () => (await w.as(teacher).get(`/sessions/${c.session}/live/faces`).expect(200)).body.data;
    await until(async () => expect((await faces()).faces).toMatchObject([
      { n: 1, kind: 'match', name: people[0].name, studentCode: people[0].code },
      { n: 2, kind: 'unknown', name: null, studentCode: null },
      { n: 3, kind: 'review' },
    ]));
    w.goto(w.day, '09:05');
    expect(await faces()).toMatchObject({ at: null, faces: [] });
    await w.as(other).get(`/sessions/${c.session}/live/faces`).expect(404);
  });

  it('เห็นซ้ำไม่เขียนทับ รอตรวจแล้วมาเห็นชัดก็เปลี่ยนให้ รูปเก่าไม่ค้าง', async () => {
    const c = await classroom();
    await c.frame('08:55', [face(0), face(1, 0.45)]);
    await until(async () => expect(await c.rows()).toHaveLength(2));
    const [first] = await w.rows('attendance', { session_id: c.session, student_id: people[0].id });
    await c.frame('09:05', [face(0), face(1)]);
    await until(async () => expect((await c.seen(people[1])).status).toBe('present'));
    expect(await w.rows('attendance', { session_id: c.session, student_id: people[0].id })).toEqual([first]);
    // ระบบลบรูปเก่าหลังเปลี่ยนผล
    await until(async () => expect(await w.files('captures', c.session)).toHaveLength(2));
  });

  it('หน้าที่สงสัยว่าเป็นรูปถ่ายรอตรวจ เจอตัวจริงสามภาพติดกันแล้วได้ผลเอง', async () => {
    const c = await classroom();
    await c.frame('08:50', [face(0, 1, { liveness: 0.05 })]);
    await until(async () => expect(await c.seen(people[0])).toMatchObject({ status: 'pending', reviewReason: 'spoof' }));
    for (const time of ['08:56', '08:57', '08:58']) await c.frame(time, [face(0, 1, { liveness: 0.9 })]);
    await until(async () => expect(await c.seen(people[0])).toMatchObject({ status: 'present', reviewReason: null }));
  });

  it('ผลจากบอร์ดตรวจซ้ำก่อน แล้วบอร์ดถามผลรายหน้าได้', async () => {
    const c = await classroom();
    w.goto(w.day, '09:01');
    const one = (n: number, crop: number) => ({
      bbox: [10, 10, 200, 240], detScore: 0.9, embedding: faceOf(FACES + n), liveness: null, crop: jpeg({ faces: [face(crop)] }).toString('base64'),
    });
    const body = (faces: object[], frameId = randomUUID()) => ({ model: 'buffalo_l', width: 1280, height: 720, faces, frameId, preset: 'zone-1' });
    const good = body([one(0, 0), one(1, 2)]);
    const sent = await w.board(c.front.token).post('/camera/faces').send(good).expect(202);
    expect(sent.body.data).toMatchObject({ queued: true, visit: [] });
    await until(async () => {
      const { body: res } = await w.board(c.front.token).get(`/camera/results?frameId=${good.frameId}`).expect(200);
      expect(res.data.results?.map((r: { kind: string }) => r.kind)).toEqual(['match', 'review']);
    });
    expect([(await c.seen(people[0])).status, (await c.seen(people[1])).status]).toEqual(['present', 'pending']);
    expect(errorCode(await w.board(c.front.token).post('/camera/faces').send({ ...good, model: 'antelope' }))).toBe('INVALID_FACES');
    expect(errorCode(await w.board(c.front.token).get('/camera/results?frameId=1'))).toBe('INVALID_FRAME_ID');
  });

  it('กล้องที่ไม่รู้จัก กล้องผิดตำแหน่ง และห้องที่ไม่มีคาบ ส่งไม่ได้', async () => {
    const c = await classroom();
    const send = (token: string) => w.board(token).post('/camera/frames').attach('image', jpeg({}), { filename: 'f.jpg', contentType: 'image/jpeg' });
    expect(errorCode(await send(randomUUID()))).toBe('BAD_CAMERA_TOKEN');
    expect(errorCode(await send(c.front.token))).toBe('NO_LIVE_SESSION');
    w.goto(w.day, '09:00');
    expect(errorCode(await send(c.door.token))).toBe('NOT_FRONT_CAMERA');
    const { body } = await w.board(c.front.token).get('/camera/session').expect(200);
    expect(body.data).toMatchObject({ session: { id: c.session }, checkin: true });
    const [camera] = await w.rows<{ last_seen_at: string | null }>('cameras', { id: c.front.id });
    expect(camera.last_seen_at).not.toBeNull();
    await w.as(teacher).put(`/schedules/${(await w.rows<{ id: string }>('schedules', { course_id: c.course }))[0].id}/overrides/${w.day}`).send({ cancelled: true });
    w.goto(w.day, '12:00');
    expect((await w.board(c.front.token).get('/camera/session')).body.data.session).toBeNull();
  });
});

describe('อาจารย์ตรวจและแก้ผล', () => {
  it('แก้เองแล้วกล้องไม่ทับ', async () => {
    const c = await classroom();
    w.goto(w.day, '09:00');
    const path = `/sessions/${c.session}/attendance/${people[0].code}`;
    await w.as(teacher).patch(path).send({ status: 'absent' }).expect(200);
    await c.frame('09:01', [face(0), face(1)]);
    await until(async () => expect((await c.seen(people[1]))?.status).toBe('present'));
    expect(await c.seen(people[0])).toMatchObject({ status: 'absent', updatedBy: teacher.name });
    await w.as(other).patch(path).send({ status: 'present' }).expect(404);
    expect(errorCode(await w.as(teacher).patch(path).send({ status: 'leave' }))).toBe('BAD_REQUEST');
    expect(errorCode(await w.as(teacher).patch(`/sessions/${c.session}/attendance/${guest.code}`).send({ status: 'late' }))).toBe('STUDENT_NOT_IN_COURSE');
  });

  it('ยืนยัน เปลี่ยนคน และไม่ใช่นักศึกษาวิชานี้', async () => {
    const c = await classroom();
    await c.frame('09:20', [face(0, 0.45), face(1, 0.45), face(2, 0.45)]);
    await until(async () => expect(await c.rows()).toHaveLength(3));
    expect(errorCode(await w.as(teacher).patch(`/sessions/${c.session}/attendance/${people[0].code}`).send({ status: 'present' }))).toBe('PENDING_REVIEW');

    // กดยืนยันทีหลัง ผลใช้เวลาที่กล้องเห็น
    w.goto(w.day, '11:00');
    await c.review(people[0], { action: 'confirm' }).expect(200);
    expect((await c.seen(people[0])).status).toBe('late');
    expect(errorCode(await c.review(people[0], { action: 'confirm' }))).toBe('NOT_PENDING');
    expect(errorCode(await c.review(people[1], { action: 'reassign', toCode: people[0].code }))).toBe('ALREADY_RECORDED');

    await c.review(people[1], { action: 'reassign', toCode: people[3].code }).expect(200);
    expect([(await c.seen(people[1])).status, (await c.seen(people[3])).status]).toEqual([null, 'late']);
    const [moved] = await w.rows<{ image_path: string }>('attendance', { session_id: c.session, student_id: people[3].id });
    expect(await w.files('captures', c.session)).toContain(moved.image_path);

    await c.review(people[2], { action: 'reject' }).expect(200);
    expect((await c.view()).unknown).toHaveLength(1);
    // กล้องเดาคนเดิมซ้ำ ไม่ขึ้นรอตรวจอีก
    await c.frame('11:01', [face(2, 0.45), face(4)]);
    await until(async () => expect((await c.seen(people[4])).status).toBe('absent'));
    expect((await c.seen(people[2])).status).toBeNull();
  });

  it('กดยืนยันกับเปลี่ยนคนพร้อมกัน สำเร็จทางเดียว', async () => {
    const c = await classroom();
    await c.frame('09:00', [face(0, 0.45)]);
    await until(async () => expect(await c.rows()).toHaveLength(1));
    const replies = await Promise.all([c.review(people[0], { action: 'reject' }), c.review(people[0], { action: 'reassign', toCode: people[1].code })]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    const rows = await c.rows();
    const unknown = await w.rows('unknown_faces', { session_id: c.session });
    expect(rows.length + unknown.length).toBe(1);
  });
});

describe('ออกนอกห้อง', () => {
  it('ออกแล้วกลับ เวลานอกห้องตรง เกินเกณฑ์แล้วติดป้าย', async () => {
    const c = await classroom();
    expect(await c.out('09:30', people[0])).toBe('confirmed');
    expect(await c.out('09:31', people[0])).toBe('duplicate');
    await c.frame('09:50', [face(0)]);
    await until(async () => expect((await c.trips())[0].back_at).not.toBeNull());
    expect((await c.seen(people[0])).outOfRoom).toMatchObject({ totalSeconds: 1200, minutes: 20, label: 'gone', trips: [{ backBy: 'front', brief: false }] });
    expect(await c.out('10:00', people[0])).toBe('confirmed');
    expect(await c.trips()).toHaveLength(2);
    w.goto(w.day, '12:30');
    const { body } = await w.as(teacher).get(`/courses/${c.course}/out-of-room?from=${w.day}&to=${w.day}`).expect(200);
    expect(body.data).toMatchObject([{ studentCode: people[0].code, trips: [{ brief: false }, { backAt: null }] }]);
    expect(errorCode(await w.as(teacher).get(`/courses/${c.course}/out-of-room?from=2025-01-01&to=2026-12-31`))).toBe('BAD_REQUEST');
  });

  it('บอร์ดส่งซ้ำไม่จดเพิ่ม และส่งช้าใช้เวลาที่ข้ามจริง', async () => {
    const c = await classroom();
    w.goto(w.day, '09:40');
    const at = new Date(w.clock.now!.getTime() - 5 * 60_000).toISOString();
    const crossingId = randomUUID();
    const send = () => w.board(c.door.token).post('/camera/door').field('direction', 'out').field('at', at).field('crossingId', crossingId)
      .attach('images', jpeg({ faces: [face(1)] }), { filename: 'd.jpg', contentType: 'image/jpeg' });
    const replies = await Promise.all([send(), send()]);
    expect(replies.map((r) => r.body.data.trip)).toEqual(['confirmed', 'confirmed']);
    const trips = await w.rows<{ out_at: string }>('door_trips', { session_id: c.session });
    expect(trips.map((t) => new Date(t.out_at).toISOString())).toEqual([at]);
    // กล้องสองตัวเห็นคนเดียวกันคนละ crossingId พร้อมกัน ฐานข้อมูลกันให้เหลือรอบเดียว
    const both = await Promise.all([c.out('09:45', people[2]), c.out('09:45', people[2])]);
    expect(both.sort()).toEqual(['confirmed', 'duplicate']);
    expect(await w.files('captures', c.session)).toHaveLength(2);
  });

  it('ไม่แน่ใจรอตรวจ ไม่เห็นหน้าเป็นไม่รู้จัก แล้วอาจารย์ระบุคนได้', async () => {
    const c = await classroom();
    expect(await c.out('09:30', people[0], 0.45)).toBe('pending');
    expect(await c.out('09:32', null)).toBe('unknown');
    const view = await c.view();
    expect([view.tripReviews.length, view.unknownTrips.length]).toEqual([1, 1]);
    const [guess, unknown] = [view.tripReviews[0].id, view.unknownTrips[0].id];
    expect(errorCode(await c.trip(unknown, { action: 'confirm' }))).toBe('TRIP_NOT_REVIEWABLE');
    expect(errorCode(await c.trip(unknown, { action: 'reassign', toCode: people[0].code }))).toBe('TRIP_OPEN');
    await c.trip(guess, { action: 'confirm' }).expect(200);

    w.goto(w.day, '10:00');
    const back = (time: string) => `${w.day}T${time}:00+07:00`;
    expect(errorCode(await c.trip(unknown, { action: 'reassign', toCode: people[1].code, backAt: back('09:00') }))).toBe('BAD_BACK_TIME');
    await c.trip(unknown, { action: 'reassign', toCode: people[1].code, backAt: back('09:42') }).expect(200);
    expect((await c.seen(people[1])).outOfRoom).toMatchObject({ totalSeconds: 600, trips: [{ backBy: 'teacher' }] });

    const path = `/sessions/${c.session}/trips/${guess}`;
    expect(errorCode(await w.as(teacher).patch(path).send({ backAt: back('11:00') }))).toBe('BAD_BACK_TIME');
    await w.as(other).patch(path).send({ backAt: back('09:40') }).expect(404);
    await w.as(teacher).patch(path).send({ backAt: back('09:40') }).expect(200);
    await w.as(teacher).delete(path).expect(200);
    expect(errorCode(await w.as(teacher).delete(path))).toBe('TRIP_NOT_FOUND');
    // เหลือรอบเดียว รูปของรอบที่ลบหายไปด้วย
    expect(await w.files('captures', c.session)).toEqual((await c.trips()).map((t) => t.image_path));
  });

  it('รอบที่เดาไว้ถูกแทนเมื่อเห็นคนเดิมชัด', async () => {
    const c = await classroom();
    expect(await c.out('09:30', people[0], 0.45)).toBe('pending');
    expect(await c.out('09:40', people[0])).toBe('confirmed');
    expect((await c.trips()).map((t) => [t.status, t.student_id]).sort()).toEqual([['confirmed', people[0].id], ['unknown', null]]);
  });

  it('คนที่ออกจากรายชื่อระหว่างรอตรวจยังจัดการได้', async () => {
    const c = await classroom();
    await c.out('09:30', people[0], 0.45);
    await w.as(teacher).delete(`/courses/${c.course}/students/${people[0].code}`).expect(200);
    const { tripReviews } = await c.view();
    expect(tripReviews).toMatchObject([{ guessCode: people[0].code, guessName: people[0].name }]);
    expect(errorCode(await c.trip(tripReviews[0].id, { action: 'confirm' }))).toBe('STUDENT_NOT_IN_COURSE');
    await c.trip(tripReviews[0].id, { action: 'reject' }).expect(200);
    expect(await c.trips()).toEqual([]);
  });
});

it('ลบวิชาแล้วผลเช็กชื่อกับรอบนอกห้องหายหมด รูปหายตอนเก็บกวาด', async () => {
  const c = await classroom();
  await c.frame('09:00', [face(0), face(99)]);
  await c.out('09:30', people[0]);
  await until(async () => expect(await w.files('captures', c.session)).toHaveLength(3));
  await w.sweepFiles('captures', [c.session]);
  expect(await w.files('captures', c.session)).toHaveLength(3);
  await w.as(teacher).delete(`/courses/${c.course}`).expect(200);
  for (const table of ['attendance', 'door_trips', 'unknown_faces']) expect(await w.rows(table, { session_id: c.session })).toEqual([]);
  expect(await w.sweepFiles('captures', [c.session])).toBe(3);
  expect(await w.files('captures', c.session)).toEqual([]);
});
