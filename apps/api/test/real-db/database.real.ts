import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { UnknownCleanupRunner } from '../../src/attendance/unknown-cleanup.runner.js';
import { ATTENDANCE_REPO, type AttendanceRepo } from '../../src/attendance/attendance.repo.js';
import { DOOR_REPO, type DoorRepo } from '../../src/door/door.repo.js';
import { addDays } from '../../src/sessions/plan-day.js';
import { jpeg } from './services.js';
import { World, type Person } from './world.js';

const w = new World();
let teacher: Person;
let student: Person;
let room: string;
let course: string;
let session: string;

beforeAll(async () => {
  await w.open();
  [teacher, student, room] = await Promise.all([w.teacher(), w.enrolled('เจ้าของ ข้อมูล', 300), w.room('D')]);
  w.goto(w.day, '07:00');
  course = (await w.as(teacher).post('/courses').send({ code: w.code('D'), name: 'วิชาฐานข้อมูล', section: '1' }).expect(201)).body.data.id;
  await w.as(teacher).post(`/courses/${course}/students`).send({ codes: student.code }).expect(201);
  await w.as(teacher).post(`/courses/${course}/schedules`).send({ weekday: w.weekday, startTime: '09:00', endTime: '12:00', roomId: room }).expect(201);
  session = (await w.rows<{ id: string }>('sessions', { course_id: course }))[0].id;
});
afterAll(() => w.close());

const TABLES = [
  'users', 'rooms', 'courses', 'enrollments', 'enrollment_removals', 'schedules', 'schedule_overrides', 'sessions', 'session_proctors',
  'attendance', 'attendance_rules', 'unknown_faces', 'door_trips', 'face_profiles', 'leave_requests', 'leave_attachments', 'notice_jobs', 'notices', 'push_devices',
  'cameras', 'camera_zones', 'camera_zoom_presets', 'saved_timetables', 'video_views',
];

// คีย์สาธารณะอยู่ในเว็บและแอป ใครก็หยิบไปเรียกฐานข้อมูลตรง ๆ ได้
describe('คนนอกใช้คีย์สาธารณะเรียกฐานข้อมูลเอง', () => {
  const open = (token?: string) => {
    const { SUPABASE_PUBLISHABLE_KEY } = process.env;
    const key = SUPABASE_PUBLISHABLE_KEY ?? /^NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=["']?([^"'\n]+)/m.exec(readFileSync('../web/.env.local', 'utf8'))![1];
    return createClient(process.env.SUPABASE_URL!, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      ...(token ? { global: { headers: { Authorization: `Bearer ${token}` } } } : {}),
    });
  };
  let clients: [string, SupabaseClient][];

  beforeAll(async () => {
    const { data } = await w.db.auth.admin.getUserById(student.id);
    const link = await w.db.auth.admin.generateLink({ type: 'magiclink', email: data.user!.email! });
    const signIn = await open().auth.verifyOtp({ type: 'magiclink', token_hash: link.data.properties!.hashed_token });
    clients = [['ไม่ได้เข้าสู่ระบบ', open()], ['เข้าสู่ระบบแล้ว', open(signIn.data.session!.access_token)]];
  });

  it('รายชื่อตารางในเทสต์นี้ครบทุกตารางที่ระบบใช้', async () => {
    const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: key = '' } = process.env;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const { definitions } = (await res.json()) as { definitions: object };
    expect(Object.keys(definitions).sort()).toEqual([...TABLES].sort());
  });

  it('อ่านไม่ได้สักแถว แม้เป็นข้อมูลของตัวเอง', async () => {
    for (const [who, db] of clients) {
      for (const table of TABLES) {
        const { data } = await db.from(table).select('*').limit(1);
        expect([who, table, data ?? []]).toEqual([who, table, []]);
      }
    }
  });

  it('เพิ่ม แก้ ลบ ไม่ได้', async () => {
    const before = await w.rows('users', { id: student.id });
    for (const [, db] of clients) {
      await db.from('users').update({ role: 'admin' }).eq('id', student.id);
      await db.from('users').delete().eq('id', student.id);
      const { error } = await db.from('attendance').insert({ session_id: session, student_id: student.id, status: 'present' });
      expect(error).not.toBeNull();
    }
    expect(await w.rows('users', { id: student.id })).toEqual(before);
    expect(await w.rows('attendance', { session_id: session })).toEqual([]);
  });

  it('เรียกฟังก์ชันของระบบไม่ได้', async () => {
    const calls: [string, object][] = [
      ['admin_change_user_role', { target_id: student.id, next_role: 'admin' }],
      ['review_leave_request', { p_request_id: session, p_teacher_id: student.id, p_decision: 'approved', p_review_note: '' }],
      ['submit_leave_batch', { p_student_id: student.id, p_session_ids: [session, session], p_reason: 'x', p_document_details: null, p_storage_path: 'x', p_file_name: 'x', p_mime_type: 'application/pdf', p_file_size: 1 }],
      ['remove_enrollment', { p_course_id: course, p_student_code: student.code }],
      ['saved_timetables_with', { p_codes: [w.code('D')] }],
    ];
    for (const [, db] of clients) {
      // 42501 คือเจอฟังก์ชันแต่ไม่มีสิทธิ์ ถ้าชื่อค่าที่ส่งผิดจะได้รหัสอื่น
      for (const [name, args] of calls) expect([name, (await db.rpc(name, args)).error?.code]).toEqual([name, '42501']);
    }
    expect(await w.rows('users', { id: student.id }, 'role')).toEqual([{ role: 'student' }]);
  });

  it('เปิด ลิสต์ หรืออัปโหลดไฟล์เองไม่ได้', async () => {
    const path = `${student.id}/front-test.jpg`;
    await w.db.storage.from('faces').upload(path, jpeg(), { contentType: 'image/jpeg' });
    for (const [, db] of clients) {
      for (const bucket of ['faces', 'captures', 'leave-evidence']) {
        const files = db.storage.from(bucket);
        expect((await files.list(student.id)).data ?? []).toEqual([]);
        expect((await files.download(path)).error).not.toBeNull();
        expect((await files.createSignedUrl(path, 60)).error).not.toBeNull();
        expect((await files.upload(`${student.id}/x.jpg`, jpeg(), { contentType: 'image/jpeg' })).error).not.toBeNull();
        const direct = await fetch(files.getPublicUrl(path).data.publicUrl);
        expect(direct.ok).toBe(false);
      }
    }
    expect(await w.files('faces', student.id)).toEqual([path]);
  });
});

describe('กฎในฐานข้อมูล', () => {
  const trip = (more: object) => ({ session_id: session, student_id: student.id, status: 'confirmed', out_at: '2027-01-01T03:00:00Z', ...more });
  const error = async (table: string, row: object) => (await w.db.from(table).insert(row)).error?.code;

  it('ข้อมูลที่ขัดกันเองบันทึกไม่ได้ แม้โค้ดจะเผลอส่งมา', async () => {
    const [{ id: schedule }] = await w.rows<{ id: string }>('schedules', { course_id: course });
    const slot = { course_id: course, room_id: room, on_date: w.day, starts_at: `${w.day}T02:00:00Z`, ends_at: `${w.day}T05:00:00Z` };
    const refused: [string, object, string][] = [
      ['sessions', slot, '23505'],
      ['sessions', { ...slot, schedule_id: schedule, starts_at: `${w.day}T03:00:00Z` }, '23505'],
      ['sessions', { ...slot, starts_at: `${w.day}T09:00:00Z`, kind: 'exam' }, '23514'],
      ['door_trips', trip({ status: 'unknown' }), '23514'],
      ['door_trips', trip({ back_at: '2027-01-01T02:00:00Z', back_by: 'front' }), '23514'],
      ['door_trips', trip({ back_at: '2027-01-01T04:00:00Z' }), '23514'],
      ['cameras', { room_id: room, kind: 'side', token_hash: 'x' }, '22P02'],
      ['attendance_rules', { course_id: course, max_missed: -1 }, '23514'],
      ['enrollments', { course_id: course, student_code: student.code }, '23505'],
      ['attendance', { session_id: session, student_id: student.id, status: 'maybe' }, '22P02'],
      ['video_views', { session_id: session, user_id: teacher.id, kind: 'other' }, '23514'],
    ];
    const codes = [];
    for (const [table, row] of refused) codes.push([table, await error(table, row)]);
    expect(codes).toEqual(refused.map(([table, , code]) => [table, code]));
  });

  it('คนหนึ่งมีรอบออกที่ยังไม่กลับได้รอบเดียว', async () => {
    expect(await error('door_trips', trip({}))).toBeUndefined();
    expect(await error('door_trips', trip({ out_at: '2027-01-01T04:00:00Z' }))).toBe('23505');
    await w.db.from('door_trips').delete().eq('session_id', session);
  });

  it('ลบห้องที่ยังมีคาบหรือกล้องไม่ได้', async () => {
    expect((await w.db.from('rooms').delete().eq('id', room)).error?.code).toBe('23503');
  });
});

it('หน้าคนแปลกหน้าเก็บเจ็ดวันแล้วลบทั้งแถวและรูป คนที่รู้จักไม่โดน', async () => {
  const seen = (days: number) => `${addDays(w.day, -days)}T03:00:00Z`;
  const path = (name: string) => `${session}/${name}.jpg`;
  for (const name of ['old', 'new', 'trip', 'known']) await w.db.storage.from('captures').upload(path(name), jpeg(), { contentType: 'image/jpeg' });
  const faces = await w.db.from('unknown_faces').insert([
    { session_id: session, image_path: path('old'), seen_at: seen(8) },
    { session_id: session, image_path: path('new'), seen_at: seen(6) },
  ]);
  const trips = await w.db.from('door_trips').insert([
    { session_id: session, status: 'unknown', out_at: seen(8), image_path: path('trip') },
    { session_id: session, status: 'confirmed', student_id: student.id, out_at: seen(8), image_path: path('known') },
  ]);
  expect([faces.error, trips.error]).toEqual([null, null]);

  // ตัวเก็บกวาดจริงดูทั้งฐานข้อมูล ในเทสต์ให้เห็นเฉพาะคาบนี้
  const [attendance, door] = [w.app.get<AttendanceRepo>(ATTENDANCE_REPO, { strict: false }), w.app.get<DoorRepo>(DOOR_REPO, { strict: false })];
  const own = (await w.rows<{ id: string }>('unknown_faces', { session_id: session })).concat(await w.rows<{ id: string }>('door_trips', { session_id: session })).map((r) => r.id);
  const mine = <T extends { id: string }>(rows: T[]) => rows.filter((r) => own.includes(r.id));
  const now = new Date(`${w.day}T03:00:00Z`);
  const runner = new UnknownCleanupRunner(
    { unknownBefore: async (at: Date) => mine(await attendance.unknownBefore(at)), removeCaptures: (p: string[]) => attendance.removeCaptures(p), deleteUnknown: (ids: string[]) => attendance.deleteUnknown(ids) } as unknown as AttendanceRepo,
    { unknownTripsBefore: async (at: Date) => mine(await door.unknownTripsBefore(at)), deleteTrips: (ids: string[]) => door.deleteTrips(ids) } as unknown as DoorRepo,
    () => now,
  );
  await runner.run();

  expect((await w.rows<{ image_path: string }>('unknown_faces', { session_id: session })).map((r) => r.image_path)).toEqual([path('new')]);
  expect((await w.rows<{ image_path: string }>('door_trips', { session_id: session })).map((r) => r.image_path)).toEqual([path('known')]);
  expect(await w.files('captures', session)).toEqual([path('known'), path('new')]);
});
