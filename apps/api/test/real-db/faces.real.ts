import { faceOf, jpeg, pdf, png } from './services.js';
import { errorCode, World, type Person } from './world.js';

const w = new World();
let admin: Person;

beforeAll(async () => {
  const email = `zzt.${w.run.toLowerCase()}.admin@dpu.ac.th`;
  await w.open([email]);
  admin = await w.person(email, 'ผู้ดูแล ทดสอบ');
});
beforeEach(() => w.goto(w.day, '09:00'));
afterAll(() => w.close());

const today = () => {
  const [year, month, day] = w.day.split('-');
  return `${day}-${month}-${Number(year) + 543}`;
};
const cardOf = (who: Person, seed: number, { date = today(), code = who.code, faces = 1 } = {}) =>
  png({
    faces: Array.from({ length: faces }, () => ({ embedding: faceOf(seed) })),
    text: ['DPU', code, 'สมหญิง', 'ทดสอบระบบ', 'คณะวิศวกรรมศาสตร์ สาขาวิชาวิศวกรรมคอมพิวเตอร์', `System Generate Date : ${date}`, 'OFFICIAL STUDENT VIRTUAL ID'],
  });
const verify = (who: Person, card: Buffer, face: Buffer) =>
  w.as(who).post('/me/identity').attach('card', card, { filename: 'card.png', contentType: 'image/png' }).attach('face', face, { filename: 'face.jpg', contentType: 'image/jpeg' });
const shot = (seed: number, yaw = 0, pitch = 0) => jpeg({ faces: [{ embedding: faceOf(seed), yaw, pitch }] });
const pose = (who: Person, name: string, image: Buffer) =>
  w.as(who).put(`/me/face/${name}`).attach('image', image, { filename: 'a.jpg', contentType: 'image/jpeg' });
const TURNS = { left: [30, 0], right: [-30, 0], up: [0, 20], down: [0, -15] } as const;
const consent = (who: Person) => w.as(who).post('/me/consent').expect(200);

describe('ลงทะเบียนใบหน้า', () => {
  it('ยอมรับ ยืนยันบัตร ถ่ายครบห้าท่า แล้วของในฐานข้อมูลกับรูปตรงกัน', async () => {
    const student = await w.student('Somying Test');
    expect(errorCode(await verify(student, cardOf(student, 1), shot(1)))).toBe('CONSENT_REQUIRED');
    await consent(student);
    expect(errorCode(await pose(student, 'left', shot(1, 30)))).toBe('IDENTITY_REQUIRED');

    const first = await verify(student, cardOf(student, 1), shot(1)).expect(200);
    expect(first.body.data).toEqual({ done: ['front'], complete: false, verified: true });
    const [user] = await w.rows('users', { id: student.id });
    expect(user).toMatchObject({ full_name: 'สมหญิง ทดสอบระบบ', faculty: 'คณะวิศวกรรมศาสตร์', major: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์' });

    for (const [name, [yaw, pitch]] of Object.entries(TURNS)) await pose(student, name, shot(1, yaw, pitch)).expect(200);
    expect((await w.as(student).get('/me/face')).body.data).toMatchObject({ complete: true, verified: true });

    const saved = await w.rows<{ image_path: string; embedding: string }>('face_profiles', { user_id: student.id });
    expect(saved).toHaveLength(5);
    // เวกเตอร์ที่อ่านกลับจากฐานข้อมูลต้องเป็นค่าเดิม
    for (const row of saved) expect(JSON.parse(row.embedding)).toEqual(faceOf(1));
    expect(await w.files('faces', student.id)).toEqual(saved.map((r) => r.image_path).sort());

    expect(errorCode(await pose(student, 'left', shot(1, 30)))).toBe('ALREADY_ENROLLED');
    expect(errorCode(await verify(student, cardOf(student, 1), shot(1)))).toBe('ALREADY_ENROLLED');
  });

  it('ถ่ายท่าเดิมซ้ำ รูปเก่าถูกลบ เหลือแถวเดียว', async () => {
    const student = await w.student();
    await consent(student);
    await verify(student, cardOf(student, 2), shot(2)).expect(200);
    await pose(student, 'left', shot(2, 30)).expect(200);
    const [before] = await w.rows<{ image_path: string }>('face_profiles', { user_id: student.id, pose: 'left' });
    await pose(student, 'left', shot(2, 35)).expect(200);
    const after = await w.rows<{ image_path: string }>('face_profiles', { user_id: student.id, pose: 'left' });
    expect(after).toHaveLength(1);
    expect(after[0].image_path).not.toBe(before.image_path);
    expect(await w.files('faces', student.id)).toHaveLength(2);
  });

  it('กดส่งท่าเดียวกันซ้อนกัน เหลือแถวเดียว รูปที่ค้างถูกเก็บกวาดทีหลัง', async () => {
    const student = await w.student();
    await consent(student);
    await verify(student, cardOf(student, 3), shot(3)).expect(200);
    const both = await Promise.all([pose(student, 'up', shot(3, 0, 20)), pose(student, 'up', shot(3, 0, 22))]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const rows = await w.rows<{ image_path: string }>('face_profiles', { user_id: student.id });
    expect(rows).toHaveLength(2);
    // ทั้งสองคำขอลบรูปเก่าของตัวเองไม่ทันกัน รูปที่ไม่มีแถวชี้ถึงจะหายตอนเก็บกวาด รูปที่ใช้อยู่ต้องไม่หาย
    await w.sweepFiles('faces', [student.id]);
    expect(await w.files('faces', student.id)).toEqual(rows.map((r) => r.image_path).sort());
  });

  it('รูปที่ใช้ไม่ได้ไม่ถูกเก็บ', async () => {
    const student = await w.student();
    await consent(student);
    await verify(student, cardOf(student, 4), shot(4)).expect(200);
    const refused = [
      [await pose(student, 'left', shot(4, -30)), 'WRONG_POSE'],
      [await pose(student, 'left', shot(5, 30)), 'NOT_SAME_PERSON'],
      [await pose(student, 'left', jpeg({ faces: [] })), 'NO_FACE'],
      [await pose(student, 'left', pdf({})), 'UNSUPPORTED_IMAGE'],
      [await pose(student, 'front', shot(4)), 'IDENTITY_REQUIRED'],
      [await pose(student, 'behind', shot(4)), 'NOT_FOUND'],
    ] as const;
    expect(refused.map(([res]) => errorCode(res))).toEqual(refused.map(([, code]) => code));
    expect(await w.rows('face_profiles', { user_id: student.id })).toHaveLength(1);
    expect(await w.files('faces', student.id)).toHaveLength(1);
  });
});

describe('ยืนยันบัตร', () => {
  it('บัตรที่ใช้ไม่ได้ไม่ทำให้บัญชีผ่าน', async () => {
    const student = await w.student();
    await consent(student);
    const refused = [
      [await verify(student, cardOf(student, 6, { code: '99000000' }), shot(6)), 'CARD_NOT_YOURS'],
      [await verify(student, cardOf(student, 6, { date: '01-01-2560' }), shot(6)), 'CARD_NOT_TODAY'],
      [await verify(student, cardOf(student, 6, { faces: 0 }), shot(6)), 'CARD_NO_FACE'],
      [await verify(student, cardOf(student, 6, { faces: 2 }), shot(6)), 'CARD_MULTIPLE_FACES'],
      [await verify(student, cardOf(student, 6), shot(7)), 'FACE_NOT_MATCH_CARD'],
      [await verify(student, png({ text: ['ใบเสร็จรับเงิน'] }), shot(6)), 'CARD_UNREADABLE'],
    ] as const;
    expect(refused.map(([res]) => errorCode(res))).toEqual(refused.map(([, code]) => code));
    const [user] = await w.rows<{ identity_verified_at: string | null }>('users', { id: student.id });
    expect(user.identity_verified_at).toBeNull();
    expect(await w.rows('face_profiles', { user_id: student.id })).toEqual([]);
    expect(await w.files('faces', student.id)).toEqual([]);
  });

  it('หน้าเดียวกันลงทะเบียนสองบัญชีไม่ได้', async () => {
    const [owner, other] = await Promise.all([w.student('เจ้าของ หน้า'), w.student('คนที่ สวมรอย')]);
    await Promise.all([consent(owner), consent(other)]);
    await verify(owner, cardOf(owner, 8), shot(8)).expect(200);
    expect(errorCode(await verify(other, cardOf(other, 8), shot(8)))).toBe('FACE_ALREADY_ENROLLED');
  });

  it('ลองเกินสิบครั้งในหนึ่งนาทีต้องรอ', async () => {
    const student = await w.student();
    await consent(student);
    const codes: (string | undefined)[] = [];
    for (let i = 0; i < 11; i++) codes.push(errorCode(await verify(student, cardOf(student, 9, { faces: 0 }), shot(9))));
    expect(codes.slice(0, 10)).toEqual(new Array(10).fill('CARD_NO_FACE'));
    expect(codes[10]).toBe('RATE_LIMITED');
  });
});

describe('แอดมินรีเซ็ตใบหน้า', () => {
  it('รีเซ็ตแล้วลงใหม่ได้ ถอนความยินยอมแล้วต้องยอมรับใหม่', async () => {
    const student = await w.student();
    await consent(student);
    await verify(student, cardOf(student, 10), shot(10)).expect(200);
    await w.as(student).delete(`/users/${student.id}/face`).expect(403);

    await w.as(admin).delete(`/users/${student.id}/face`).expect(200);
    expect(await w.rows('face_profiles', { user_id: student.id })).toEqual([]);
    expect(await w.files('faces', student.id)).toEqual([]);
    expect((await w.as(student).get('/me/face')).body.data).toEqual({ done: [], complete: false, verified: false });
    await verify(student, cardOf(student, 10), shot(10)).expect(200);

    await w.as(admin).delete(`/users/${student.id}/face?withdraw=1`).expect(200);
    const [user] = await w.rows<{ pdpa_consent_at: string | null }>('users', { id: student.id });
    expect(user.pdpa_consent_at).toBeNull();
    expect(errorCode(await verify(student, cardOf(student, 10), shot(10)))).toBe('CONSENT_REQUIRED');
  });

  it('id ที่ไม่มีหรือผิดรูปแบบได้ 404', async () => {
    await w.as(admin).delete('/users/abc/face').expect(404);
    await w.as(admin).delete('/users/00000000-0000-4000-8000-000000000000/face').expect(404);
  });
});
