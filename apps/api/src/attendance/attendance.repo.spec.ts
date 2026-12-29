import { expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseAttendanceRepo, type CameraRecord } from './attendance.repo.js';
import { fakeDb as realDb } from '../../test/fixtures/fake-db.js';
import { DEFAULT_RULES } from '../courses/courses.service.js';

const record: CameraRecord = {
  sessionId: 's1',
  userId: 'u1',
  status: 'pending',
  firstSeenAt: new Date('2026-11-01T02:00:00Z'),
  confidence: 0.5,
  imagePath: 's1/u1.jpg',
  reviewReason: 'spoof',
};

function fakeDb(result: unknown = []) {
  const writes: Record<string, unknown>[] = [];
  const q: Record<string, unknown> = {};
  q.upsert = (row: Record<string, unknown>) => (writes.push(row), q);
  q.update = (row: Record<string, unknown>) => (writes.push(row), q);
  for (const name of ['eq', 'is', 'in']) q[name] = () => q;
  q.select = () => q;
  q.maybeSingle = async () => ({ data: result, error: null });
  q.then = (resolve: (v: unknown) => void) =>
    resolve({ data: Array.isArray(result) ? [{ student_id: 'u1' }] : [result], error: null });
  const db = { from: () => q };
  return { db: db as unknown as SupabaseClient, writes };
}

it('insertIfAbsent เขียน review_reason ตาม record', async () => {
  const { db, writes } = fakeDb();
  await new SupabaseAttendanceRepo(db).insertIfAbsent(record);
  expect(writes[0]).toMatchObject({ status: 'pending', review_reason: 'spoof' });
});

it('replacePending เขียน review_reason ตาม record และล้างเมื่อเป็น null', async () => {
  const a = fakeDb();
  await new SupabaseAttendanceRepo(a.db).replacePending(record);
  expect(a.writes[0]).toMatchObject({ review_reason: 'spoof' });
  const b = fakeDb();
  await new SupabaseAttendanceRepo(b.db).replacePending({
    ...record,
    status: 'present',
    reviewReason: null,
  });
  expect(b.writes[0]).toMatchObject({ status: 'present', review_reason: null });
});

it('findMany คืนสถานะและเวลาที่เห็นครั้งแรก แยกตามคน', async () => {
  const { db } = fakeDb({
    student_id: 'u1',
    first_seen_at: '2026-10-20T02:00:00Z',
    status: 'pending',
    updated_by: null,
    image_path: 'x',
    review_reason: 'spoof',
  });
  const rows = await new SupabaseAttendanceRepo(db).findMany('s1', ['u1', 'u2']);
  expect(rows.get('u1')).toMatchObject({
    reviewReason: 'spoof',
    firstSeenAt: new Date('2026-10-20T02:00:00Z'),
  });
  expect(rows.has('u2')).toBe(false);
});

describe('ฝั่งกล้องกับฐานข้อมูล', () => {
  const session = {
    course_id: 'c1', starts_at: '2027-01-04T02:00:00Z', ends_at: '2027-01-04T05:00:00Z', kind: 'class',
    late_after_min: null, absent_after_min: null, out_of_room_limit_min: null,
  };

  it('เกณฑ์ของคาบ: วิชาตั้งไว้ใช้ของวิชา ไม่ได้ตั้งใช้ค่าเริ่มต้น คาบที่ลบแล้วไม่มี', async () => {
    const own = { late_after_min: 7, absent_after_min: 30, out_of_room_limit_min: 12 };
    const context = (rules: unknown[], sessions: unknown[] = [session]) =>
      new SupabaseAttendanceRepo(realDb(({ path }) => (path === 'sessions' ? sessions : rules)).db).sessionContext('s1');
    expect(await context([own])).toEqual({
      courseId: 'c1', startsAt: new Date(session.starts_at), endsAt: new Date(session.ends_at),
      rules: { lateAfterMin: 7, absentAfterMin: 30, outOfRoomLimitMin: 12 },
    });
    expect((await context([]))?.rules).toEqual(DEFAULT_RULES);
    expect(await context([own], [])).toBeNull();
  });

  it('ใบหน้าของทั้งห้องถามทีละ 50 คน เฉพาะโมเดลที่ใช้อยู่', async () => {
    const users = Array.from({ length: 120 }, (_, n) => `u${n}`);
    const { db, requests } = realDb(({ query }) =>
      query.user_id.slice(4, -1).split(',').map((id) => ({ user_id: id, pose: 'front', embedding: '[1,0]' })),
    );
    const faces = await new SupabaseAttendanceRepo(db).faceEmbeddings(users, 'm1');
    expect(faces.map(({ userId }) => userId)).toEqual(users);
    expect(faces[0]).toEqual({ userId: 'u0', pose: 'front', embedding: [1, 0] });
    expect(requests.map(({ query }) => query.model)).toEqual(['eq.m1', 'eq.m1', 'eq.m1']);
  });

  it('กล้องเขียนได้เฉพาะคนที่ยังไม่มีผล และแทนได้เฉพาะแถวรอตรวจที่อาจารย์ยังไม่แตะ', async () => {
    const { db, requests } = realDb(() => []);
    const repo = new SupabaseAttendanceRepo(db);
    const record = {
      sessionId: 's1', userId: 'u1', status: 'present' as const, firstSeenAt: new Date(session.starts_at),
      confidence: 0.9, imagePath: null, reviewReason: null,
    };
    expect(await repo.insertIfAbsent(record)).toBe(false);
    expect(await repo.replacePending(record)).toBe(false);
    expect(requests[0].prefer).toContain('resolution=ignore-duplicates');
    expect(requests[1].query).toMatchObject({ session_id: 'eq.s1', student_id: 'eq.u1', status: 'eq.pending', updated_by: 'is.null' });
  });

  it('รูปคนที่ไม่รู้จักลบตามอายุ ทีละก้อน', async () => {
    const { db, requests } = realDb(({ method }) => (method === 'GET' ? [{ id: 'x1', image_path: 's1/a.jpg' }] : []));
    const repo = new SupabaseAttendanceRepo(db);
    expect(await repo.unknownBefore(new Date(session.starts_at))).toEqual([{ id: 'x1', imagePath: 's1/a.jpg' }]);
    expect(requests[0].query.seen_at).toBe('lt.2027-01-04T02:00:00.000Z');
    await repo.deleteUnknown(Array.from({ length: 51 }, (_, n) => `x${n}`));
    await repo.removeCaptures(Array.from({ length: 101 }, (_, n) => `${n}.jpg`));
    await repo.removeCaptures([]);
    expect(requests.slice(1).map(({ method, path }) => `${method} ${path}`)).toEqual([
      'DELETE unknown_faces', 'DELETE unknown_faces', 'DELETE object/captures', 'DELETE object/captures',
    ]);
  });
});
