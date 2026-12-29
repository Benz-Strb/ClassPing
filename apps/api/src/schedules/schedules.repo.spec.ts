import { expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fakeDb } from '../../test/fixtures/fake-db.js';
import { SupabaseSchedulesRepo } from './schedules.repo.js';

it('คาบจริงที่ยกเลิกแล้วไม่นับเป็นคาบค้างที่ชน', async () => {
  const calls: unknown[][] = [];
  const query = {
    eq: (...args: unknown[]) => (calls.push(['eq', ...args]), query),
    is: (...args: unknown[]) => (calls.push(['is', ...args]), query),
    gte: () => query,
    lte: () => query,
    order: () => query,
    range: async () => ({ data: [], error: null }),
  };
  const db = { from: () => ({ select: () => query }) };

  await new SupabaseSchedulesRepo(db as unknown as SupabaseClient).listClassSessionsOn('2026-10-26');

  expect(calls).toContainEqual(['eq', 'kind', 'class']);
  expect(calls).toContainEqual(['is', 'cancelled_at', null]);
});

it('ตารางทั้งระบบเกิน 1000 แถวก็ดึงครบ', async () => {
  const all = Array.from({ length: 2500 }, (_, i) => ({
    id: `s${i}`,
    course_id: `c${i}`,
    weekday: 1,
    start_time: '09:00:00',
    end_time: '12:00:00',
    room_id: 'A',
  }));
  const query = {
    order: () => query,
    range: async (from: number, to: number) => ({ data: all.slice(from, to + 1), error: null }),
  };
  const db = { from: () => ({ select: () => query }) } as unknown as SupabaseClient;
  const rows = await new SupabaseSchedulesRepo(db).listAll();
  expect(new Set(rows.map((r) => r.id)).size).toBe(2500);
});

const row = {
  id: 'x1', course_id: 'c1', weekday: 1, start_time: '09:00:00', end_time: '12:00:00', room_id: 'r1',
  rooms: { name: '593' }, courses: { code: 'CS1' },
};
const schedule = { id: 'x1', courseId: 'c1', weekday: 1, startTime: '09:00', endTime: '12:00', roomId: 'r1', courseCode: 'CS1', roomName: '593' };
const change = { schedule_id: 'x1', on_date: '2027-01-04', cancelled: false, room_id: null, start_time: '10:00:00', end_time: null };
const override = { scheduleId: 'x1', onDate: '2027-01-04', cancelled: false, roomId: null, startTime: '10:00', endTime: null };

it('ตารางเรียน: เวลาตัดวินาทีออก และห้องหรือวิชาที่หายไปเป็นค่าว่าง', async () => {
  const { db, requests } = fakeDb(({ query }) => (query.id ? [] : [row, { ...row, id: 'x2', rooms: null, courses: null }]));
  const repo = new SupabaseSchedulesRepo(db);
  expect(await repo.listByCourse('c1')).toEqual([schedule, { ...schedule, id: 'x2', courseCode: '', roomName: '' }]);
  expect(requests[0].query).toMatchObject({ course_id: 'eq.c1', order: 'weekday.asc,start_time.asc' });
  expect(await repo.findById('x9')).toBeNull();
});

it('ตารางเรียน: เพิ่ม แก้บางช่อง และลบ', async () => {
  const { db, requests } = fakeDb(({ method }) => (method === 'DELETE' ? new Response(null, { status: 204 }) : row));
  const repo = new SupabaseSchedulesRepo(db);
  expect(await repo.insert({ courseId: 'c1', weekday: 0, startTime: '09:00', endTime: '12:00', roomId: 'r1' })).toEqual(schedule);
  await repo.update('x1', { roomId: 'r2' });
  await repo.remove('x1');
  expect(requests.map(({ method, query, body }) => [method, query.id, body])).toEqual([
    ['POST', undefined, { course_id: 'c1', weekday: 0, start_time: '09:00', end_time: '12:00', room_id: 'r1' }],
    ['PATCH', 'eq.x1', { room_id: 'r2' }],
    ['DELETE', 'eq.x1', undefined],
  ]);
});

it('เปลี่ยนเฉพาะวัน: อ่านตามช่วง และไม่มีตารางให้หาก็ไม่ยิง', async () => {
  const { db, requests } = fakeDb(({ query }) => (Number(query.offset ?? 0) ? [] : [change]));
  const repo = new SupabaseSchedulesRepo(db);
  expect(await repo.listOverrides([], '2027-01-01', '2027-01-31')).toEqual([]);
  expect(requests).toEqual([]);
  expect(await repo.listOverrides(['x1'], '2027-01-01', '2027-01-31')).toEqual([override]);
  expect(await repo.listOverridesBetween('2027-01-01', '2027-01-31')).toEqual([override]);
  expect(await repo.listOverridesOnDate('2027-01-04')).toEqual([override]);
  expect(requests[0].query).toMatchObject({ schedule_id: 'in.(x1)', on_date: 'gte.2027-01-01 & lte.2027-01-31' });
});

it('เปลี่ยนเฉพาะวัน: วันเดิมทับของเดิม และบอกว่ามีให้ลบไหม', async () => {
  const { db, requests } = fakeDb(({ method }) => (method === 'DELETE' ? [] : change));
  const repo = new SupabaseSchedulesRepo(db);
  expect(await repo.saveOverride(override)).toEqual(override);
  expect(requests[0].query.on_conflict).toBe('schedule_id,on_date');
  expect(await repo.removeOverride('x1', '2027-01-04')).toBe(false);
  expect(requests[1].query).toMatchObject({ schedule_id: 'eq.x1', on_date: 'eq.2027-01-04' });
});

it('คาบสอบที่ใช้เช็กเวลาชน', async () => {
  const slot = { id: 's1', course_id: 'c1', room_id: 'r1', on_date: '2027-01-04', starts_at: '2027-01-04T02:00:00Z', ends_at: '2027-01-04T05:00:00Z', rooms: null, courses: { code: 'CS1' } };
  const { db, requests } = fakeDb(({ query }) => (Number(query.offset ?? 0) ? [] : [slot]));
  expect(await new SupabaseSchedulesRepo(db).listExamsBetween('2027-01-01', '2027-01-31')).toEqual([
    { id: 's1', courseId: 'c1', courseCode: 'CS1', roomId: 'r1', roomName: '', onDate: '2027-01-04', startsAt: new Date(slot.starts_at), endsAt: new Date(slot.ends_at) },
  ]);
  expect(requests[0].query).toMatchObject({ kind: 'eq.exam', cancelled_at: 'is.null' });
});
