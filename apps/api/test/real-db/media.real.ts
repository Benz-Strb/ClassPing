import { toInstant } from '../../src/sessions/plan-day.js';
import { jpeg } from './services.js';
import { errorCode, World, type Person } from './world.js';

const w = new World();
let admin: Person;
let teacher: Person;
let next: Person;
let proctor: Person;
let student: Person;
let room: string;
let front: { id: string; token: string };
let door: { id: string; token: string };
// ห้องเดียวกัน เรียน 09:00-10:00 แล้ววิชาของอาจารย์อีกคนต่อ 10:00-11:00 บ่ายเป็นสอบ
let first: string;
let second: string;
let exam: string;

beforeAll(async () => {
  const email = `zzt.${w.run.toLowerCase()}.admin@dpu.ac.th`;
  await w.open([email]);
  [admin, teacher, next, proctor, student, room] = await Promise.all([
    w.person(email, 'แอดมินทดสอบ'), w.teacher(), w.teacher('next'), w.teacher('proctor'), w.student(), w.room('M'),
  ]);
  [front, door] = await Promise.all([w.camera(room, 'front'), w.camera(room, 'door')]);
  w.goto(w.day, '07:00');
  const course = async (who: Person, code: string, startTime: string, endTime: string) => {
    const { body } = await w.as(who).post('/courses').send({ code: w.code(code), name: `วิชา ${code}`, section: '1' }).expect(201);
    await w.as(who).post(`/courses/${body.data.id}/schedules`).send({ weekday: w.weekday, startTime, endTime, roomId: room }).expect(201);
    const [{ id }] = await w.rows<{ id: string }>('sessions', { course_id: body.data.id });
    return { course: body.data.id as string, session: id };
  };
  const a = await course(teacher, 'A', '09:00', '10:00');
  first = a.session;
  second = (await course(next, 'B', '10:00', '11:00')).session;
  exam = (await w.as(teacher).post(`/courses/${a.course}/exams`).send({
    title: 'กลางภาค', date: w.day, start: '13:00', end: '15:00', roomId: room, lateAfterMin: 15, absentAfterMin: 30, outOfRoomLimitMin: 5, proctorIds: [proctor.id],
  }).expect(201)).body.data.id;
});
afterAll(() => w.close());

const live = (who: Person, session: string, query = '') => w.as(who).post(`/sessions/${session}/live${query}`);
const views = (session: string) => w.rows<{ user_id: string; kind: string }>('video_views', { session_id: session });
const ask = (body: object) => w.as('').post('/media/auth').send(body);
const watch = (camera: string, token: string, id = 'viewer') => ask({ action: 'read', protocol: 'webrtc', path: `cam/${camera}`, id, token });
const at = (time: string) => toInstant(w.day, time);

describe('กล้องสด', () => {
  it('แต่ละคนเห็นเฉพาะคาบที่มีสิทธิ์', async () => {
    const mine = async (who: Person) => (await w.as(who).get(`/live/sessions?date=${w.day}`).expect(200)).body.data.filter((s: { roomName: string }) => s.roomName.includes(w.run)).map((s: { id: string }) => s.id);
    expect(await mine(admin)).toEqual([first, second, exam]);
    expect(await mine(teacher)).toEqual([first, exam]);
    expect(await mine(next)).toEqual([second]);
    expect(await mine(proctor)).toEqual([exam]);
    await w.as(student).get(`/live/sessions?date=${w.day}`).expect(403);
    await w.as(teacher).get('/live/sessions?date=2026-02-30').expect(400);
  });

  it('เปิดก่อนเวลาได้ แต่ห้องที่คาบก่อนยังไม่จบเห็นได้แค่เจ้าของคาบนั้น', async () => {
    w.goto(w.day, '08:30');
    expect(errorCode(await live(teacher, first))).toBe('NOT_LIVE');
    w.goto(w.day, '08:45');
    await live(teacher, first).expect(200);
    w.goto(w.day, '09:50');
    expect(errorCode(await live(next, second))).toBe('NOT_LIVE');
    expect(errorCode(await live(next, first))).toBe('SESSION_NOT_FOUND');
    w.goto(w.day, '10:00');
    await live(next, second).expect(200);
    expect(errorCode(await live(teacher, first))).toBe('NOT_LIVE');
  });

  it('ใบผ่านใช้ได้ครั้งเดียว เฉพาะกล้องนั้น และหมดเมื่อเปลี่ยนคาบ', async () => {
    w.goto(w.day, '09:59');
    const { body } = await live(teacher, first).expect(200);
    expect(body.data.whepUrl).toContain(`cam/${front.id}/whep`);
    await watch(door.id, body.data.token).expect(401);
    await watch(front.id, body.data.token, '').expect(401);
    await watch(front.id, body.data.token).expect(204);
    await watch(front.id, body.data.token).expect(401);
    const late = await live(teacher, first).expect(200);
    w.goto(w.day, '10:00');
    await watch(front.id, late.body.data.token).expect(401);
  });

  it('กล้องส่งภาพด้วยใบผ่านของตัวเอง ใบผ่านคนดูหรือของกล้องอื่นส่งไม่ได้', async () => {
    w.goto(w.day, '09:10');
    const { body } = await w.board(front.token).get('/camera/session').expect(200);
    expect(body.data.session.id).toBe(first);
    const token = new URL(body.data.stream.url).searchParams.get('token');
    const publish = (camera: string, value: unknown) => ask({ action: 'publish', protocol: 'rtsp', path: `cam/${camera}`, query: `token=${value}` });
    await publish(front.id, token).expect(204);
    await publish(door.id, token).expect(401);
    const viewer = await live(teacher, first).expect(200);
    await publish(front.id, viewer.body.data.token).expect(401);
    await publish(front.id, front.token).expect(401);
    w.goto(w.day, '12:00');
    expect((await w.board(front.token).get('/camera/session').expect(200)).body.data).toMatchObject({ session: null, stream: null });
    await w.board('wrong').get('/camera/session').expect(401);
  });

  it('จดว่าใครดูครั้งเดียวต่อการดูหนึ่งครั้ง แอดมินเห็นรายการ', async () => {
    const before = (await views(exam)).length;
    w.goto(w.day, '13:30');
    for (let i = 0; i < 3; i++) await live(proctor, exam).expect(200);
    await live(proctor, exam, '?camera=door').expect(200);
    expect(await views(exam)).toHaveLength(before + 2);
    const { body } = await w.as(admin).get('/admin/video-views').expect(200);
    const seen = body.data.filter((v: { viewerEmail: string }) => v.viewerEmail === proctor.email);
    expect(seen).toMatchObject([{ kind: 'live', courseCode: w.code('A'), sessionKind: 'exam', sessionTitle: 'กลางภาค', isTeacherOfCourse: true }]);
    await w.as(teacher).get('/admin/video-views').expect(403);
    expect(errorCode(await w.as(admin).get('/admin/video-views?from=2026-01-01&to=2026-03-01'))).toBe('RANGE_TOO_LONG');
    expect(errorCode(await live(proctor, exam, '?camera=side'))).toBe('BAD_REQUEST');
  });
});

describe('ดูย้อนหลัง', () => {
  const link = (who: Person, session: string, body: object) => w.as(who).post(`/sessions/${session}/recording/link`).send(body);
  const clip = (start: string, more: object = {}) => ({ start: at(start).toISOString(), duration: 60, ...more });

  it('ได้เฉพาะช่วงของคาบตัวเอง ไม่เห็นภาพของวิชาก่อนหน้า', async () => {
    w.goto(w.day, '20:00');
    w.services.recordings.set(`cam/${front.id}`, [{ start: at('08:30').toISOString(), duration: 3 * 3600 }]);
    const list = async (who: Person, session: string, query = '') => (await w.as(who).get(`/sessions/${session}/recording${query}`).expect(200)).body.data;
    expect((await list(teacher, first)).segments).toEqual([{ start: at('08:40').toISOString(), duration: 80 * 60 }]);
    expect((await list(next, second)).segments).toEqual([{ start: at('10:00').toISOString(), duration: 60 * 60 }]);
    expect(await list(teacher, first, '?camera=door')).toMatchObject({ segments: [], cameras: ['front', 'door'], canDownload: true });
    expect(errorCode(await link(next, second, clip('09:55')))).toBe('BAD_REQUEST');
    expect(errorCode(await w.as(next).get(`/sessions/${first}/recording`))).toBe('SESSION_NOT_FOUND');
    expect(errorCode(await w.as(teacher).get('/sessions/abc/recording'))).toBe('SESSION_NOT_FOUND');
  });

  it('คนคุมสอบดูได้แต่ดาวน์โหลดไม่ได้ ลิงก์ดูเอาไปดาวน์โหลดก็ไม่ได้', async () => {
    w.goto(w.day, '20:00');
    expect(errorCode(await link(proctor, exam, clip('13:10', { download: true })))).toBe('DOWNLOAD_NOT_ALLOWED');
    const watching = (await link(proctor, exam, clip('13:10')).expect(200)).body.data.url as string;
    const list = await w.as('').get(`${watching}/index.m3u8`).buffer(true).parse((res, done) => { let text = ''; res.on('data', (d) => (text += d)); res.on('end', () => done(null, text)); }).expect(200);
    expect(list.body.match(/seg\/\d+/g)).toHaveLength(10);
    expect(errorCode(await w.as('').get(watching))).toBe('DOWNLOAD_NOT_ALLOWED');

    const saving = (await link(teacher, exam, clip('13:10', { download: true })).expect(200)).body.data.url as string;
    const file = await w.as('').get(saving).expect(200);
    expect(file.headers['content-disposition']).toContain('-1310-front.mp4');
    expect((await views(exam)).filter((v) => v.kind !== 'live').map((v) => [v.user_id, v.kind]).sort()).toEqual([[proctor.id, 'playback'], [teacher.id, 'download']].sort());
    w.goto(w.day, '20:11');
    expect(errorCode(await w.as('').get(saving))).toBe('LINK_EXPIRED');
    expect(errorCode(await w.as('').get(`${watching.slice(0, -2)}xx/index.m3u8`))).toBe('LINK_EXPIRED');
  });

  it('งดคาบกลางคัน ดูได้ถึงตอนที่งด ลิงก์เก่าของช่วงหลังใช้ไม่ได้', async () => {
    w.goto(w.day, '09:30');
    const old = (await link(teacher, first, clip('09:45')).expect(200)).body.data.url as string;
    const [{ schedule_id }] = await w.rows<{ schedule_id: string }>('sessions', { id: first });
    await w.as(teacher).put(`/schedules/${schedule_id}/overrides/${w.day}`).send({ cancelled: true }).expect(200);
    w.goto(w.day, '09:35');
    expect(errorCode(await live(teacher, first))).toBe('NOT_LIVE');
    expect(errorCode(await w.as('').get(`${old}/index.m3u8`))).toBe('LINK_EXPIRED');
    const { body } = await w.as(teacher).get(`/sessions/${first}/recording`).expect(200);
    expect(body.data.segments).toEqual([{ start: at('08:40').toISOString(), duration: 50 * 60 }]);
    // ห้องว่างแล้ว วิชาถัดไปเปิดกล้องก่อนเวลาได้ และไม่เห็นภาพก่อนตอนที่งด
    w.goto(w.day, '09:45');
    await live(next, second).expect(200);
    w.goto(w.day, '20:00');
    const after = await w.as(next).get(`/sessions/${second}/recording`).expect(200);
    expect(after.body.data.segments[0].start).toBe(at('09:40').toISOString());
  });
});

describe('ตั้งโซนกล้อง', () => {
  const setup = () => `/admin/cameras/${front.id}`;
  const rect = { x1: 0.1, y1: 0.2, x2: 0.5, y2: 0.6 };
  const zones = (n: number, preset = 'p') => ({
    restPreset: `${preset}0`,
    zones: Array.from({ length: n }, (_, i) => ({ name: `โซน ${i + 1}`, widePreset: `${preset}${i}`, zooms: [{ name: 'ซ้าย', preset: `${preset}${i}a`, rect }, { name: 'ขวา', preset: `${preset}${i}b`, rect }] })),
  });
  const save = (body: object, who = admin, id = front.id) => w.as(who).put(`/admin/cameras/${id}/zones`).send(body);
  const read = async () => (await w.as(admin).get(`${setup()}/zones`).expect(200)).body.data;

  it('บันทึกแล้วบอร์ดได้โซนเดียวกันตามลำดับ', async () => {
    w.goto(w.day, '13:05');
    await save(zones(3)).expect(200);
    expect(await read()).toEqual(zones(3));
    const { body } = await w.board(front.token).get('/camera/session').expect(200);
    expect(body.data).toMatchObject({ ...zones(3), checkinUntil: at('13:30').toISOString(), doorUntil: at('13:15').toISOString() });
    await save(zones(1, 'q')).expect(200);
    expect(await read()).toEqual(zones(1, 'q'));
    expect(await w.rows('camera_zones', { camera_id: front.id })).toHaveLength(1);
  });

  it('ข้อมูลผิดไม่ลบโซนเดิม', async () => {
    const before = await read();
    const bad = { ...zones(1), zones: [{ ...zones(1).zones[0], zooms: [{ name: 'x', preset: 'x', rect: { ...rect, x1: 0.9 } }] }] };
    for (const body of [bad, zones(13), { zones: [{ name: ' ', widePreset: 'a' }] }]) await save(body).expect(400);
    await save(zones(1), teacher).expect(403);
    expect(errorCode(await save(zones(1), admin, door.id))).toBe('NOT_FRONT_CAMERA');
    expect(errorCode(await save(zones(1), admin, '00000000-0000-4000-8000-000000000000'))).toBe('CAMERA_NOT_FOUND');
    expect(await read()).toEqual(before);
  });

  it('กดบันทึกพร้อมกัน ได้ชุดใดชุดหนึ่งครบ ไม่ปนกัน', async () => {
    await Promise.all([save(zones(4, 'x')), save(zones(2, 'y'))]);
    expect([zones(4, 'x'), zones(2, 'y')]).toContainEqual(await read());
  });

  it('สั่งกล้องแล้วบอร์ดรับงาน ส่งภาพกลับ แอดมินเปิดภาพได้', async () => {
    w.goto(w.day, '12:00');
    await w.as(admin).post(`${setup()}/setup`).expect(200);
    const jobs = async () => (await w.board(front.token).get('/camera/commands').expect(200)).body.data;
    const [ask] = (await jobs()).commands;
    await w.board(front.token).post(`/camera/commands/${ask.id}`).send({ ok: true, presets: [{ token: 'p0', name: 'ประตู' }] }).expect(200);
    expect((await w.as(admin).get(`${setup()}/presets`).expect(200)).body.data.presets).toEqual([{ token: 'p0', name: 'ประตู' }]);
    expect(errorCode(await w.as(admin).post(`${setup()}/goto`).send({ preset: 'zz' }))).toBe('UNKNOWN_PRESET');

    await w.as(admin).post(`${setup()}/snapshot`).send({ preset: 'p0' }).expect(202);
    const [shot] = (await jobs()).commands;
    expect(shot).toMatchObject({ type: 'snapshot', preset: 'p0' });
    const picture = jpeg();
    await w.board(front.token).post(`/camera/commands/${shot.id}`).attach('image', picture, { filename: 'a.jpg', contentType: 'image/jpeg' }).expect(200);
    const seen = await w.as(admin).get(`${setup()}/snapshot?preset=p0`).buffer(true).expect(200);
    expect(Buffer.from(seen.body).equals(picture)).toBe(true);
    expect(errorCode(await w.board(front.token).post(`/camera/commands/${shot.id}`).send({ ok: false, error: 'x' }))).toBe('COMMAND_DONE');
    await w.board(door.token).get('/camera/commands').expect(403);

    w.goto(w.day, '13:05');
    expect(errorCode(await w.as(admin).post(`${setup()}/goto`).send({ preset: 'p0' }))).toBe('PATROL_ACTIVE');
    await w.as(admin).post(`${setup()}/goto`).send({ preset: 'p0', force: true }).expect(202);
    const log = (await w.as(admin).get(`${setup()}/commands`).expect(200)).body.data;
    expect(log.at(-1)).toMatchObject({ type: 'goto', preset: 'p0', status: 'queued' });
  });

  it('หน้าแอดมินเห็นกล้องและเวลาที่ติดต่อล่าสุด', async () => {
    const { body } = await w.as(admin).get('/admin/cameras').expect(200);
    const mine = body.data.filter((c: { id: string }) => [front.id, door.id].includes(c.id));
    expect(mine).toHaveLength(2);
    expect(JSON.stringify(body)).not.toContain('token');
  });
});

it('ห้องที่มีกล้องภาพรวม กล้องหน้าห้องไม่ส่งวิดีโอ คนดูได้ภาพจากกล้องภาพรวม', async () => {
  const overview = await w.camera(room, 'overview');
  w.goto(w.day, '14:00');
  expect((await w.board(front.token).get('/camera/session').expect(200)).body.data.stream).toBeNull();
  expect((await w.board(overview.token).get('/camera/session').expect(200)).body.data).toMatchObject({ checkin: false, stream: { fps: 15 } });
  const { body } = await live(teacher, exam).expect(200);
  expect(body.data.whepUrl).toContain(overview.id);
  expect((await w.as(teacher).get(`/sessions/${exam}/live/faces`).expect(200)).body.data).toMatchObject({ mode: 'list', faces: [] });
});
