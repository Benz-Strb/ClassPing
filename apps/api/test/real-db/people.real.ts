import { createClient } from '@supabase/supabase-js';
import { errorCode, World, type Person } from './world.js';

const w = new World();
let admin: Person;
let teacher: Person;
let student: Person;

beforeAll(async () => {
  const adminEmail = `zzt.${w.run.toLowerCase()}.admin@dpu.ac.th`;
  await w.open([adminEmail]);
  [admin, teacher, student] = await Promise.all([
    w.person(adminEmail, 'แอดมินทดสอบ'),
    w.teacher(),
    w.student('ทดสอบ เข้าระบบ'),
  ]);
});
afterAll(() => w.close());

describe('เข้าสู่ระบบ', () => {
  it('เข้าครั้งแรกสร้างแถวตามเมล', async () => {
    const rows = await Promise.all([admin, teacher, student].map((p) => w.rows('users', { id: p.id }, 'role, student_id, full_name, email')));
    expect(rows.flat()).toEqual([
      { role: 'admin', student_id: null, full_name: admin.name, email: admin.email },
      { role: 'teacher', student_id: null, full_name: teacher.name, email: teacher.email },
      { role: 'student', student_id: student.code, full_name: student.name, email: student.email },
    ]);
  });

  it('เข้าพร้อมกันหลายคำขอได้บัญชีเดียว', async () => {
    const code = w.studentCode();
    const person = await w.signUp(`${code}@dpu.ac.th`, 'ทดสอบ พร้อมกัน');
    const replies = await Promise.all(Array.from({ length: 6 }, () => w.as(person).get('/me')));
    expect(replies.map((r) => r.status)).toEqual(Array(6).fill(200));
    expect(await w.rows('users', { id: person.id })).toHaveLength(1);
  });

  it('แก้ชื่อหรือบทบาทไว้แล้ว เข้าใหม่ไม่ทับ', async () => {
    const person = await w.student('ชื่อจาก Google');
    await w.db.from('users').update({ full_name: 'ชื่อจาก บัตร' }).eq('id', person.id);
    const { body } = await w.as(person).get('/me').expect(200);
    expect(body.data).toMatchObject({ fullName: 'ชื่อจาก บัตร', googleName: 'ชื่อจาก Google', studentId: person.code });
  });

  it('token ปลอม เมลนอกมหาลัย และบัญชีที่ไม่ได้มาจาก Google เข้าไม่ได้', async () => {
    const fake = await w.as('fake').get('/me');
    expect([fake.status, errorCode(fake)]).toEqual([401, 'UNAUTHORIZED']);

    const outside = await w.signUp('zzt@gmail.com', 'คนนอก', '');
    const res = await w.as(outside).get('/me');
    expect([res.status, errorCode(res)]).toEqual([403, 'DOMAIN_NOT_ALLOWED']);
    expect(await w.rows('users', { id: outside.id })).toEqual([]);

    // token จริงจาก Supabase ของบัญชีทดสอบที่ไม่ได้ผูก Google
    const { data } = await w.db.auth.admin.getUserById(outside.id);
    const link = await w.db.auth.admin.generateLink({ type: 'magiclink', email: data.user!.email! });
    const client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const session = await client.auth.verifyOtp({ type: 'magiclink', token_hash: link.data.properties!.hashed_token });
    const real = await w.as(session.data.session!.access_token).get('/me');
    expect([real.status, errorCode(real)]).toEqual([403, 'PROVIDER_NOT_ALLOWED']);
  });

  it('ยินยอม PDPA กดซ้ำไม่เปลี่ยนเวลาเดิม', async () => {
    const first = await w.as(student).post('/me/consent');
    const again = await w.as(student).post('/me/consent');
    expect(first.body.data.pdpaConsentAt).toBeTruthy();
    expect(again.body.data.pdpaConsentAt).toBe(first.body.data.pdpaConsentAt);
  });
});

describe('แอดมินจัดการบัญชี', () => {
  const change = (id: string, role: string, by = admin) => w.as(by).patch(`/admin/users/${id}/role`).send({ role });

  it('รายชื่อผู้ใช้มีคนที่เพิ่งเข้าระบบ', async () => {
    const { body } = await w.as(admin).get('/admin/users').expect(200);
    const ids = body.data.map((u: { id: string }) => u.id);
    expect(ids).toEqual(expect.arrayContaining([admin.id, teacher.id, student.id]));
  });

  it('เปลี่ยนบทบาทแล้วมีผลทันที', async () => {
    const person = await w.student();
    await change(person.id, 'teacher').expect(200);
    await w.as(person).get('/courses').expect(200);
    await change(person.id, 'student').expect(200);
    await w.as(person).get('/courses').expect(403);
    expect(await w.rows('users', { id: person.id }, 'role')).toEqual([{ role: 'student' }]);
  });

  it('อาจารย์ที่ยังมีวิชาเปลี่ยนบทบาทไม่ได้', async () => {
    const owner = await w.teacher('owner');
    await w.as(owner).post('/courses').send({ code: w.code(1), name: 'วิชาทดสอบ' }).expect(201);
    const res = await change(owner.id, 'student');
    expect([res.status, errorCode(res)]).toEqual([409, 'TEACHER_HAS_COURSES']);
    expect(await w.rows('users', { id: owner.id }, 'role')).toEqual([{ role: 'teacher' }]);
  });

  it('คนที่ไม่มีอยู่ บทบาทที่ไม่มี และคนที่ไม่ใช่แอดมิน', async () => {
    const missing = await change('00000000-0000-4000-8000-000000000000', 'teacher');
    expect([missing.status, errorCode(missing)]).toEqual([404, 'USER_NOT_FOUND']);
    await change(student.id, 'owner').expect(400);
    await change('ไม่ใช่รหัส', 'teacher').expect(400);
    await change(student.id, 'admin', teacher).expect(403);
    const locked = await change(admin.id, 'teacher');
    expect(errorCode(locked)).toBe('ADMIN_EMAIL_LOCKED');
  });
});

describe('ห้อง', () => {
  const name = (label: string) => `ZZT${w.run} ${label}`;

  it('เพิ่มห้องแล้วอาจารย์เลือกได้ ชื่อซ้ำเพิ่มไม่ได้', async () => {
    const { body } = await w.as(admin).post('/admin/rooms').send({ name: `  ${name('101')} ` }).expect(201);
    expect(body.data.name).toBe(name('101'));
    const list = await w.as(teacher).get('/rooms').expect(200);
    expect(list.body.data).toContainEqual(expect.objectContaining({ id: body.data.id, name: name('101') }));
    const again = await w.as(admin).post('/admin/rooms').send({ name: name('101') });
    expect(again.status).toBe(409);
    expect(await w.rows('rooms', { name: name('101') })).toHaveLength(1);
  });

  it('เพิ่มชื่อเดียวกันพร้อมกันได้ห้องเดียว', async () => {
    const replies = await Promise.all(Array.from({ length: 4 }, () => w.as(admin).post('/admin/rooms').send({ name: name('102') })));
    expect(replies.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    expect(await w.rows('rooms', { name: name('102') })).toHaveLength(1);
  });

  it('นำเข้าหลายห้องข้ามชื่อที่มีแล้ว', async () => {
    const names = [name('101'), name('201'), name('202'), name('201').toLowerCase()];
    const { body } = await w.as(admin).post('/admin/rooms/import').send({ names }).expect(201);
    expect(body.data.added.map((r: { name: string }) => r.name).sort()).toEqual([name('201'), name('202')]);
    expect(body.data.skipped).toBe(2);
    const again = await w.as(admin).post('/admin/rooms/import').send({ names }).expect(201);
    expect(again.body.data).toEqual({ added: [], skipped: 4 });
  });

  it('รายการห้องและกล้องของแอดมินครบกว่า 200 แถว', async () => {
    const [rooms, cameras] = await Promise.all([w.as(admin).get('/admin/rooms'), w.as(admin).get('/admin/cameras')]);
    const { count } = await w.db.from('rooms').select('id', { count: 'exact', head: true });
    expect(rooms.body.data).toHaveLength(count!);
    expect(cameras.status).toBe(200);
    expect(JSON.stringify(cameras.body)).not.toContain('token');
  });
});
