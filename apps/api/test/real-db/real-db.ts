import { existsSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// ข้อมูลที่เทสต์สร้างหาเจอจากชื่อพวกนี้เสมอ ใช้ตอนลบทิ้ง
export const TEST_EMAIL = /^classping-test-[a-z]+-\d+@example\.com$/;
export const TEST_ROOM = 'ZZT';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const JOB_ROWS = /^\/rest\/v1\/notice_jobs\?id=(eq\.\d+|in\.\([\d,]+\))$/;
const READS = /\/storage\/v1\/object\/(list|sign)\//;

export interface DbCall {
  method: string;
  path: string;
  status: number;
  error?: string;
}

export interface RealDb {
  db: SupabaseClient;
  calls: DbCall[];
}

export function loadEnv() {
  if (process.env.REAL_DB_TEST !== '1') {
    throw new Error('เทสต์ชุดนี้เขียนฐานข้อมูลจริง ตั้ง REAL_DB_TEST=1 ก่อนรัน');
  }
  if (existsSync('.env')) process.loadEnvFile('.env');
}

// เขียนหรือลบได้เฉพาะของที่เทสต์สร้าง คำสั่งที่แตะ id ของข้อมูลจริงจะไม่ถูกส่งออกไป
export async function connect(): Promise<RealDb> {
  const { SUPABASE_URL: url = '', SUPABASE_SERVICE_ROLE_KEY: key = '' } = process.env;
  const calls: DbCall[] = [];
  let real: string[] = [];
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const target = decodeURIComponent(input instanceof Request ? input.url : String(input));
        const method = init?.method ?? 'GET';
        const path = target.replace(/^https?:\/\/[^/]+/, '');
        if (!['GET', 'HEAD'].includes(method) && !READS.test(path)) {
          let sent = path + (typeof init?.body === 'string' ? init.body : '');
          // งานแจ้งเตือนใช้เลขลำดับ ต้องเปิดดูก่อนว่าเป็นของใคร
          const jobs = JOB_ROWS.exec(path)?.[1];
          if (jobs) sent += await (await fetch(`${url}/rest/v1/notice_jobs?select=payload&id=${jobs}`, { headers: init?.headers })).text();
          const hit = real.find((id) => sent.includes(id));
          if (hit) throw new Error(`คำสั่ง ${method} ${path} แตะข้อมูลจริง`);
          if (/^\/rest\/v1\/(?!rpc)/.test(path) && ['PATCH', 'DELETE'].includes(method) && !jobs && !UUID.test(path)) {
            throw new Error(`คำสั่ง ${method} ${path} ไม่ได้ระบุแถว`);
          }
        }
        const res = await fetch(input, init);
        const call: DbCall = { method, path, status: res.status };
        if (!res.ok) call.error = await res.clone().text();
        calls.push(call);
        return res;
      },
    },
  });

  real = await realIds(db);
  return { db, calls };
}

// id ของข้อมูลที่ไม่ใช่ของเทสต์
async function realIds(db: SupabaseClient): Promise<string[]> {
  const rows = (table: string, columns: string) =>
    must(db.from(table).select(columns).limit(1000)) as unknown as Promise<Record<string, string>[]>;
  const [testers, users, rooms, courses, cameras, sessions, schedules] = await Promise.all([
    testAccounts(db),
    rows('users', 'id'),
    rows('rooms', 'id, name'),
    rows('courses', 'id, teacher_id'),
    rows('cameras', 'id, room_id'),
    rows('sessions', 'id, course_id'),
    rows('schedules', 'id, course_id'),
  ]);
  const realUsers = users.map((u) => u.id).filter((id) => !testers.includes(id));
  const realRooms = rooms.filter((r) => !r.name.startsWith(TEST_ROOM)).map((r) => r.id);
  const realCourses = courses.filter((c) => realUsers.includes(c.teacher_id)).map((c) => c.id);
  return [
    ...realUsers,
    ...realRooms,
    ...realCourses,
    ...cameras.filter((c) => realRooms.includes(c.room_id)).map((c) => c.id),
    ...[...sessions, ...schedules].filter((s) => realCourses.includes(s.course_id)).map((s) => s.id),
  ];
}

async function testAccounts(db: SupabaseClient, run = ''): Promise<string[]> {
  const { data, error } = await db.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw new Error(error.message);
  return data.users
    .filter((u) => TEST_EMAIL.test(u.email ?? '') && u.email!.startsWith(`classping-test-${run.toLowerCase()}`))
    .map((u) => u.id);
}

async function must<T>(query: PromiseLike<{ data: T | null; error: { message: string } | null }>) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as T;
}

async function filesUnder(db: SupabaseClient, bucket: string, folder: string): Promise<string[]> {
  const entries = await must(db.storage.from(bucket).list(folder, { limit: 1000 }));
  const nested = await Promise.all(
    entries.map((e) =>
      e.id === null ? filesUnder(db, bucket, `${folder}/${e.name}`) : [`${folder}/${e.name}`],
    ),
  );
  return nested.flat();
}

async function emptyFolders(db: SupabaseClient, bucket: string, folders: string[]) {
  const files = (await Promise.all(folders.map((f) => filesUnder(db, bucket, f)))).flat();
  if (files.length) await must(db.storage.from(bucket).remove(files));
}

// ลบทุกอย่างของเทสต์รอบ run (ไม่ใส่ = ทุกรอบที่ค้างอยู่) แล้วเช็กว่าไม่เหลือ
export async function removeTestData(db: SupabaseClient, run = '') {
  const people = await testAccounts(db, run);
  const rooms = (await must(db.from('rooms').select('id').like('name', `${TEST_ROOM}${run}%`))).map((r) => r.id as string);

  if (people.length) {
    const courses = (await must(db.from('courses').select('id').in('teacher_id', people))).map((c) => c.id as string);
    if (courses.length) {
      const sessions = await must(db.from('sessions').select('id').in('course_id', courses).limit(1000));
      await emptyFolders(db, 'captures', sessions.map((s) => s.id as string));
      await must(db.from('notice_jobs').delete().in('payload->>courseId', courses));
      await must(db.from('courses').delete().in('id', courses));
    }
    await must(db.from('notice_jobs').delete().in('payload->>studentId', people));
    await emptyFolders(db, 'faces', people);
    await emptyFolders(db, 'leave-evidence', people);
  }
  if (rooms.length) {
    await must(db.from('cameras').delete().in('room_id', rooms));
    await must(db.from('rooms').delete().in('id', rooms));
  }
  for (const id of people) {
    const removed = await db.auth.admin.deleteUser(id);
    if (removed.error) throw new Error(removed.error.message);
  }
  if (people.length) {
    const left = await must(db.from('users').select('id').in('id', people));
    const jobs = await must(db.from('notice_jobs').select('id').in('payload->>studentId', people));
    if (left.length || jobs.length) throw new Error('ลบบัญชีทดสอบไม่หมด');
  }
  return { people: people.length, rooms: rooms.length };
}
