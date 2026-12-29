import { afterEach, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseAttendanceAdminRepo } from './attendance-admin.repo.js';
import { dbFails, fakeDb as realDb } from '../../test/fixtures/fake-db.js';
import { DEFAULT_RULES } from '../courses/courses.service.js';

function fakeDb(rows: unknown[] = []) {
  const writes: Record<string, unknown>[] = [];
  const filters: [string, unknown[]][] = [];
  const q: Record<string, unknown> = {};
  q.delete = () => q;
  q.upsert = (row: Record<string, unknown>) => (writes.push(row), q);
  q.update = (row: Record<string, unknown>) => (writes.push(row), q);
  for (const name of ['eq', 'in', 'select']) {
    q[name] = (...args: unknown[]) => (filters.push([name, args]), q);
  }
  q.then = (resolve: (v: unknown) => void) => resolve({ data: rows, error: null });
  const db = { from: () => q };
  return { db: db as unknown as SupabaseClient, writes, filters };
}

it('setStatus ล้าง review_reason', async () => {
  const { db, writes } = fakeDb();
  await new SupabaseAttendanceAdminRepo(db).setStatus('s1', 'u1', 'present', 't1');
  expect(writes[0]).toMatchObject({ status: 'present', review_reason: null });
});

it('moveRow ล้าง review_reason', async () => {
  const { db, writes } = fakeDb([{ student_id: 'u2' }]);
  await new SupabaseAttendanceAdminRepo(db).moveRow('s1', 'u1', 'u2', 'present', 't1');
  expect(writes[0]).toMatchObject({ student_id: 'u2', review_reason: null });
});

it('moveRow / deleteRow เขียนเฉพาะแถว pending', async () => {
  const move = fakeDb([{ student_id: 'u2' }]);
  await new SupabaseAttendanceAdminRepo(move.db).moveRow('s1', 'u1', 'u2', 'present', 't1');
  expect(move.filters).toContainEqual(['eq', ['status', 'pending']]);
  const del = fakeDb([{ student_id: 'u1' }]);
  await new SupabaseAttendanceAdminRepo(del.db).deleteRow('s1', 'u1');
  expect(del.filters).toContainEqual(['eq', ['status', 'pending']]);
});

it('moveRow / deleteRow ไม่เจอแถว pending (เปลี่ยนไปแล้ว) ได้ 409 NOT_PENDING', async () => {
  const { db } = fakeDb([]);
  const repo = new SupabaseAttendanceAdminRepo(db);
  await expect(repo.moveRow('s1', 'u1', 'u2', 'present', 't1')).rejects.toMatchObject({
    status: 409,
    code: 'NOT_PENDING',
  });
  await expect(repo.deleteRow('s1', 'u1')).rejects.toMatchObject({
    status: 409,
    code: 'NOT_PENDING',
  });
});

it('listBySession คืน reviewReason', async () => {
  const { db } = fakeDb([
    {
      student_id: 'u1',
      status: 'pending',
      first_seen_at: null,
      confidence: null,
      image_path: null,
      updated_by: null,
      review_reason: 'spoof',
      editor: null,
    },
  ]);
  const rows = await new SupabaseAttendanceAdminRepo(db).listBySession('s1');
  expect(rows[0]).toMatchObject({ reviewReason: 'spoof' });
});

it('usersByIds คืนรหัสและชื่อ และไม่ยิงคำสั่งเมื่อไม่มี id', async () => {
  const { db } = fakeDb([{ id: 'u9', student_id: '66000099', full_name: 'เก้า' }]);
  const repo = new SupabaseAttendanceAdminRepo(db);
  expect(await repo.usersByIds(['u9'])).toEqual([
    { id: 'u9', studentCode: '66000099', fullName: 'เก้า' },
  ]);
  expect(await repo.usersByIds([])).toEqual([]);
});

afterEach(() => vi.useRealTimers());

it('signCaptures ใช้ URL เดิมของรูปเดิมจนครึ่งหนึ่งของอายุ แล้วค่อยเซ็นใหม่', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-07T10:00:00Z'));
  let n = 0;
  const calls: string[][] = [];
  const db = {
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => {
          calls.push(paths);
          n += 1;
          return { data: paths.map((path) => ({ path, signedUrl: `${path}?t=${n}` })), error: null };
        },
      }),
    },
  } as unknown as SupabaseClient;
  const repo = new SupabaseAttendanceAdminRepo(db);
  const first = await repo.signCaptures(['a', 'b'], 600);
  vi.advanceTimersByTime(5000);
  const second = await repo.signCaptures(['a', 'b', 'c'], 600);
  expect(second.get('a')).toBe(first.get('a'));
  expect(second.get('b')).toBe(first.get('b'));
  expect(calls[1]).toEqual(['c']);
  vi.advanceTimersByTime(300_000);
  const third = await repo.signCaptures(['a'], 600);
  expect(third.get('a')).not.toBe(first.get('a'));
});

describe('หน้าเช็กชื่อกับฐานข้อมูล', () => {
  it('คาบที่ลบแล้วยังอ่านได้แต่บอกว่าลบแล้ว ไม่มีคาบได้ null', async () => {
    const row = {
      id: 's1', kind: 'class', title: null, course_id: 'c1', schedule_id: null, room_id: 'r1', on_date: '2027-01-04',
      starts_at: '2027-01-04T02:00:00Z', ends_at: '2027-01-04T05:00:00Z', late_after_min: null, absent_after_min: null,
      out_of_room_limit_min: null, cancelled_at: '2027-01-03T00:00:00Z', rooms: { name: '593' },
    };
    const find = (rows: unknown[]) => new SupabaseAttendanceAdminRepo(realDb(() => rows).db).session('s1');
    expect(await find([row])).toMatchObject({ id: 's1', courseId: 'c1', roomName: '593', startsAt: new Date(row.starts_at), cancelled: true });
    expect(await find([{ ...row, cancelled_at: null }])).toMatchObject({ cancelled: false });
    expect(await find([])).toBeNull();
  });

  it('วิชาที่ยังไม่ตั้งเกณฑ์ใช้ค่าเริ่มต้น', async () => {
    const rules = (rows: unknown[]) => new SupabaseAttendanceAdminRepo(realDb(() => rows).db).rules('c1');
    expect(await rules([])).toEqual(DEFAULT_RULES);
    expect(await rules([{ late_after_min: 5, absent_after_min: null, out_of_room_limit_min: 9 }])).toEqual({
      lateAfterMin: 5, absentAfterMin: null, outOfRoomLimitMin: 9,
    });
  });

  it('คนที่ไม่รู้จักเรียงใหม่สุดก่อน ไม่เกินจำนวนที่ขอ', async () => {
    const { db, requests } = realDb(() => [{ image_path: 'a.jpg', seen_at: '2027-01-04T02:00:00Z' }]);
    const repo = new SupabaseAttendanceAdminRepo(db);
    expect(await repo.recentUnknown('s1', 5)).toEqual([{ imagePath: 'a.jpg', seenAt: new Date('2027-01-04T02:00:00Z') }]);
    expect(requests[0].query).toMatchObject({ session_id: 'eq.s1', order: 'seen_at.desc', limit: '5' });
  });

  it('คาบที่อนุมัติลาแล้วแก้ผลไม่ได้ และย้ายไปหาคนที่มีผลแล้วไม่ได้', async () => {
    const repo = (code: string, message: string) => new SupabaseAttendanceAdminRepo(realDb(() => dbFails(code, message, 400)).db);
    await expect(repo('P0001', 'ATTENDANCE_HAS_APPROVED_LEAVE').setStatus('s1', 'u1', 'present', 't1'))
      .rejects.toMatchObject({ code: 'ATTENDANCE_HAS_APPROVED_LEAVE' });
    await expect(repo('23505', 'dup').moveRow('s1', 'u1', 'u2', 'present', 't1')).rejects.toMatchObject({ code: 'ALREADY_RECORDED' });
  });

  it('รูปที่เซ็นไม่ได้ข้ามไป ไม่มีรูปก็ไม่ยิง', async () => {
    const { db, requests } = realDb(() => [
      { path: 'a.jpg', signedURL: null, error: 'missing' }, { path: 'b.jpg', signedURL: '/object/sign/captures/b.jpg?token=x', error: null },
    ]);
    const repo = new SupabaseAttendanceAdminRepo(db);
    expect((await repo.signCaptures([], 60)).size).toBe(0);
    expect(requests).toEqual([]);
    expect([...(await repo.signCaptures(['a.jpg', 'b.jpg'], 60)).keys()]).toEqual(['b.jpg']);
  });
});
