import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { CLEANUP_REPO, type Bucket, type CleanupRepo } from '../../src/cleanup/cleanup.repo.js';
import { sweepBucket } from '../../src/cleanup/orphan-files.runner.js';
import { CLOCK } from '../../src/common/clock.js';
import { addDays, bangkokDate, toInstant, weekdayOf } from '../../src/sessions/plan-day.js';
import { SUPABASE_ADMIN } from '../../src/supabase/supabase.module.js';
import { connect, loadEnv, removeTestData, TEST_ROOM, type DbCall } from './real-db.js';
import { faceOf, startServices, type Services } from './services.js';

export interface Person {
  id: string;
  token: string;
  email: string;
  // รหัสนักศึกษา อาจารย์เป็น ''
  code: string;
  name: string;
}

const letters = (count: number) =>
  Array.from({ length: count }, () => String.fromCharCode(65 + randomInt(26))).join('');

export class World {
  readonly run = letters(8);
  readonly clock: { now: Date | null } = { now: null };
  app: INestApplication;
  url = '';
  db: SupabaseClient;
  calls: DbCall[] = [];
  services: Services;
  private readonly accounts = new Map<string, User>();
  private seat = 0;

  // วันที่ใช้สอนในเทสต์ เลยช่วงที่ API ตัวจริงสร้างคาบล่วงหน้า จะได้ไม่มาแก้คาบของเทสต์
  readonly day = addDays(bangkokDate(new Date()), 8);
  readonly weekday = weekdayOf(this.day);

  async open(admins: string[] = []): Promise<this> {
    loadEnv();
    this.services = await startServices();
    const { TEST_REDIS_PORT: redis } = process.env;
    if (!redis || redis === '6379') throw new Error('ตั้ง TEST_REDIS_PORT เป็น Redis แยกของเทสต์');
    Object.assign(process.env, {
      ADMIN_EMAILS: admins.join(','),
      REDIS_HOST: '127.0.0.1',
      REDIS_PORT: redis,
      FACE_SERVICE_URL: this.services.url,
      LEAVE_OCR_SERVICE_URL: this.services.url,
      LEAVE_OCR_SERVICE_TOKEN: 'x'.repeat(32),
      MEDIA_TOKEN_SECRET: 't'.repeat(32),
      MEDIA_SERVER_SECRET: 's'.repeat(32),
      MEDIA_PLAYBACK_URL: this.services.url,
      MEDIA_API_URL: this.services.url,
      MATCH_ACCEPT_MIN: '0.5',
      MATCH_REVIEW_MIN: '0.36',
      LIVENESS_MIN: '0.15',
      LIVENESS_STREAK: '3',
      CAMERA_OPEN_BEFORE_MIN: '20',
      OCR_TEXT_LOG_DIR: '',
      MATCH_LOG: '',
    });
    const { db, calls } = await connect();
    this.db = db;
    this.calls = calls;

    // เข้าสู่ระบบด้วย Google จริงไม่ได้ จึงแทนเฉพาะขั้นนี้ token อื่นยังส่งไปถาม Supabase
    const ask = db.auth.getUser.bind(db.auth);
    db.auth.getUser = async (token) => {
      const user = token ? this.accounts.get(token) : undefined;
      return user ? { data: { user }, error: null } : ask(token);
    };

    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SUPABASE_ADMIN)
      .useValue(db)
      .overrideProvider(CLOCK)
      .useValue(() => this.clock.now ?? new Date())
      .compile();
    this.app = module.createNestApplication();
    configureApp(this.app);
    await this.app.listen(0, '127.0.0.1');
    this.url = await this.app.getUrl();
    return this;
  }

  // สมัครบัญชีเปล่าให้ แถวใน users เกิดตอนเรียก API ครั้งแรกเหมือนของจริง
  async signUp(email: string, name: string, hd = 'dpu.ac.th'): Promise<Person> {
    const seat = ++this.seat;
    const { data, error } = await this.db.auth.admin.createUser({
      email: `classping-test-${this.run.toLowerCase()}-${seat}@example.com`,
      email_confirm: true,
    });
    if (error) throw new Error(error.message);
    const token = `token-${this.run}-${seat}`;
    const identity = { email, email_verified: true, full_name: name, custom_claims: { hd } };
    this.accounts.set(token, {
      ...data.user,
      identities: [{ provider: 'google', identity_data: identity }],
    } as unknown as User);
    return { id: data.user.id, token, email, code: /^\d+(?=@)/.exec(email)?.[0] ?? '', name };
  }

  async person(email: string, name: string): Promise<Person> {
    const person = await this.signUp(email, name);
    await this.as(person).get('/me').expect(200);
    return person;
  }

  teacher(label = 'teacher') {
    return this.person(`zzt.${this.run.toLowerCase()}.${label}@dpu.ac.th`, `อาจารย์ทดสอบ ${this.run}`);
  }

  student(name = 'ทดสอบ ระบบ') {
    return this.person(`${this.studentCode()}@dpu.ac.th`, name);
  }

  // นักศึกษาที่ลงทะเบียนหน้าครบแล้ว seed คือหน้าของคนนั้น
  async enrolled(name: string, seed: number): Promise<Person> {
    const person = await this.student(name);
    const at = new Date().toISOString();
    const poses = ['front', 'left', 'right', 'up', 'down'].map((pose) => ({
      user_id: person.id,
      pose,
      image_path: `${person.id}/${pose}-test.jpg`,
      embedding: JSON.stringify(faceOf(seed)),
      model: 'buffalo_l',
    }));
    const saved = await this.db.from('face_profiles').insert(poses);
    const verified = await this.db.from('users').update({ pdpa_consent_at: at, identity_verified_at: at, identity_score: 0.9 }).eq('id', person.id);
    const error = saved.error ?? verified.error;
    if (error) throw new Error(error.message);
    return person;
  }

  // ไฟล์ทั้งหมดในโฟลเดอร์ (รวมโฟลเดอร์ย่อย door)
  async files(bucket: string, folder: string): Promise<string[]> {
    const { data, error } = await this.db.storage.from(bucket).list(folder, { limit: 1000 });
    if (error) throw new Error(error.message);
    const found = await Promise.all(data.map((e) => (e.id === null ? this.files(bucket, `${folder}/${e.name}`) : [`${folder}/${e.name}`])));
    return found.flat().sort();
  }

  // ตัวเก็บกวาดไฟล์ของระบบ จำกัดให้เห็นเฉพาะโฟลเดอร์ของเทสต์ ทำเหมือนผ่านไปแล้ว 2 ชั่วโมง
  async sweepFiles(bucket: Bucket, folders: string[]) {
    const repo = this.app.get<CleanupRepo>(CLEANUP_REPO, { strict: false });
    const only: CleanupRepo = {
      folders: async () => folders,
      files: (b, folder) => repo.files(b, folder),
      existingOwners: (b, ids) => repo.existingOwners(b, ids),
      referenced: (b, paths) => repo.referenced(b, paths),
      remove: (b, paths) => repo.remove(b, paths),
    };
    return sweepBucket(only, bucket, new Date(Date.now() + 2 * 60 * 60 * 1000));
  }

  studentCode = () => `99${String(randomInt(1_000_000)).padStart(6, '0')}`;

  async room(label = 'A'): Promise<string> {
    const { data, error } = await this.db
      .from('rooms')
      .insert({ name: `${TEST_ROOM}${this.run} ${label}` })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    return data.id as string;
  }

  async camera(roomId: string, kind: 'front' | 'door' | 'overview') {
    const token = randomUUID();
    const { data, error } = await this.db
      .from('cameras')
      .insert({ room_id: roomId, kind, token_hash: createHash('sha256').update(token).digest('hex') })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    return { id: data.id as string, token };
  }

  code = (n: number | string) => `ZZT${this.run}${n}`;
  // รหัสวิชาที่อ่านจากเอกสารได้ ต้องเป็นตัวอักษรไม่เกิน 6 ตัวตามด้วยเลข
  paperCode = (n: number) => `ZZ${this.run.slice(0, 4)}${n}`;

  // ตั้งนาฬิกาของระบบ ไม่ใส่ = กลับไปเวลาจริง
  goto(date?: string, time?: string) {
    this.clock.now = date && time ? toInstant(date, time) : null;
  }

  as(person: Person | string) {
    const token = typeof person === 'string' ? person : person.token;
    const send = (method: 'get' | 'post' | 'put' | 'patch' | 'delete') => (path: string) =>
      request(this.url)[method](path).set('Authorization', `Bearer ${token}`);
    return { get: send('get'), post: send('post'), put: send('put'), patch: send('patch'), delete: send('delete') };
  }

  board(token: string) {
    const send = (method: 'get' | 'post') => (path: string) =>
      request(this.url)[method](path).set('x-camera-token', token);
    return { get: send('get'), post: send('post') };
  }

  async rows<T = Record<string, unknown>>(table: string, where: Record<string, unknown>, columns = '*'): Promise<T[]> {
    let query = this.db.from(table).select(columns);
    for (const [column, value] of Object.entries(where)) {
      query = value === null ? query.is(column, null) : query.eq(column, value as string);
    }
    const { data, error } = await query;
    if (error) throw new Error(`${table}: ${error.message}`);
    return data as T[];
  }

  // คำสั่งที่ฐานข้อมูลตอบว่าผิด ตั้งแต่ครั้งก่อนที่ถาม
  takeDbErrors(): DbCall[] {
    const failed = this.calls.filter((c) => c.status >= 400);
    this.calls.length = 0;
    return failed;
  }

  async close() {
    this.goto();
    await this.app?.close();
    await this.services?.close();
    if (this.db) await removeTestData(this.db, this.run);
  }
}

export const errorCode = (res: { body: unknown }) => (res.body as { error?: { code?: string } }).error?.code;
