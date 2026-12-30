import { fakeDb, page } from '../../test/fixtures/fake-db.js';
import { SupabaseSessionsRepo } from './sessions.repo.js';

const startsAt = new Date('2027-01-04T02:00:00Z');
const endsAt = new Date('2027-01-04T05:00:00Z');
const row = {
  id: 's1', kind: 'class', title: null, schedule_id: null, course_id: 'c1', room_id: 'r1', on_date: '2027-01-04',
  starts_at: '2027-01-04T02:00:00+00:00', ends_at: '2027-01-04T05:00:00+00:00', cancelled_at: null, rooms: { name: '593' },
};

it('คาบของวิชาในช่วงวันที่ รวมคาบที่ลบแล้วพร้อมเวลาที่ลบ', async () => {
  const { db, requests } = fakeDb(() => [row, { ...row, id: 's2', cancelled_at: '2027-01-03T00:00:00Z', rooms: null }]);
  const sessions = await new SupabaseSessionsRepo(db).listByCourse('c1', '2027-01-01', '2027-01-31');
  expect(sessions).toEqual([
    { id: 's1', kind: 'class', title: null, scheduleId: null, courseId: 'c1', roomId: 'r1', onDate: '2027-01-04', startsAt, endsAt, roomName: '593', cancelledAt: null },
    expect.objectContaining({ id: 's2', roomName: '', cancelledAt: new Date('2027-01-03T00:00:00Z') }),
  ]);
  expect(requests[0].query).toMatchObject({ course_id: 'eq.c1', on_date: 'gte.2027-01-01 & lte.2027-01-31' });
});

it('วิชาที่มีคาบในช่วงนั้น เกิน 1000 คาบก็ครบและไม่ซ้ำ', async () => {
  const rows = Array.from({ length: 1500 }, (_, n) => ({ course_id: n < 1499 ? 'c1' : 'c2' }));
  const { db } = fakeDb((request) => page(rows, request));
  expect(await new SupabaseSessionsRepo(db).courseIdsInRange('2027-01-01', '2027-01-31')).toEqual(['c1', 'c2']);
});

it('สร้างและแก้คาบเก็บเวลาเป็น UTC', async () => {
  const { db, requests } = fakeDb(() => new Response(null, { status: 201 }));
  const repo = new SupabaseSessionsRepo(db);
  await repo.insert([{ scheduleId: 'x1', courseId: 'c1', roomId: 'r1', onDate: '2027-01-04', startsAt, endsAt }]);
  await repo.update('s1', { roomId: 'r2', startsAt, endsAt });
  const times = { starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString() };
  expect(requests.map(({ method, query, body }) => [method, query.id, body])).toEqual([
    ['POST', undefined, [{ schedule_id: 'x1', course_id: 'c1', room_id: 'r1', on_date: '2027-01-04', ...times }]],
    ['PATCH', 'eq.s1', { room_id: 'r2', ...times }],
  ]);
});

it('ลบคาบแบบเก็บประวัติ กู้คืน และลบจริง แตะเฉพาะคาบที่เลือก', async () => {
  const { db, requests } = fakeDb(() => new Response(null, { status: 204 }));
  const repo = new SupabaseSessionsRepo(db);
  await repo.cancel(['s1', 's2'], startsAt);
  await repo.restore(['s1']);
  await repo.remove(['s2']);
  expect(requests.map(({ method, query, body }) => [method, query.id, body])).toEqual([
    ['PATCH', 'in.(s1,s2)', { cancelled_at: startsAt.toISOString() }],
    ['PATCH', 'in.(s1)', { cancelled_at: null }],
    ['DELETE', 'in.(s2)', undefined],
  ]);
});

it('ไม่เลือกคาบไหนเลย ไม่ยิงคำสั่งที่จะกระทบทั้งตาราง', async () => {
  const { db, requests } = fakeDb(() => []);
  const repo = new SupabaseSessionsRepo(db);
  await repo.insert([]);
  await repo.remove([]);
  await repo.cancel([], startsAt);
  await repo.restore([]);
  expect(await repo.withRecords([])).toEqual([]);
  expect(requests).toEqual([]);
});

it('คาบที่มีใบลาหรือผลเช็กชื่อต้องเก็บแถวไว้', async () => {
  const { db } = fakeDb(() => [
    { id: 's1', leave_requests: [{ id: 'l' }], attendance: [] },
    { id: 's2', leave_requests: [], attendance: [{ student_id: 'u' }] },
    { id: 's3', leave_requests: [], attendance: [] },
  ]);
  expect(await new SupabaseSessionsRepo(db).withRecords(['s1', 's2', 's3'])).toEqual(['s1', 's2']);
});
