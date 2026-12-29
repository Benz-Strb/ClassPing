import { fakeDb, page } from '../../test/fixtures/fake-db.js';
import { TimetablesRepo } from './timetables.repo.js';

const saved = { rows: [], saved_at: '2026-12-01', expires_at: '2027-05-01', identity: { studentId: '66000001', fullName: 'ก' }, ownership_proof: 'p' };
const timetable = { rows: [], savedAt: '2026-12-01', expiresAt: '2027-05-01', identity: saved.identity, ownershipProof: 'p' };

it('ตารางที่หมดอายุแล้วไม่ถูกหยิบมาใช้', async () => {
  vi.useFakeTimers({ now: new Date('2027-01-04T00:00:00Z') });
  const { db, requests } = fakeDb(() => []);
  expect(await new TimetablesRepo(db).saved('u1')).toBeNull();
  expect(requests[0].query).toMatchObject({ user_id: 'eq.u1', expires_at: 'gt.2027-01-04T00:00:00.000Z' });
  vi.useRealTimers();
});

it('คนหนึ่งมีตารางเดียว บันทึกใหม่ทับของเดิม', async () => {
  const { db, requests } = fakeDb(({ method }) => (method === 'GET' ? [saved] : saved));
  const repo = new TimetablesRepo(db);
  expect(await repo.save('u1', timetable)).toEqual(timetable);
  expect(requests[0]).toMatchObject({ query: { on_conflict: 'user_id' }, body: { user_id: 'u1', ...saved } });
  expect(await repo.saved('u1')).toEqual(timetable);
});

it('ลบตารางของคนเดียว', async () => {
  const { db, requests } = fakeDb(() => new Response(null, { status: 204 }));
  await new TimetablesRepo(db).reset('u1');
  expect(requests[0]).toMatchObject({ method: 'DELETE', path: 'saved_timetables', query: { user_id: 'eq.u1' } });
});

it('ล้างคาบสอนเฉพาะวิชาที่เลือก ไม่เลือกวิชาไหนก็ไม่ล้าง', async () => {
  const { db, requests } = fakeDb(() => [{ course_id: 'c1' }, { course_id: 'c1' }]);
  const repo = new TimetablesRepo(db);
  expect(await repo.clearSchedules([])).toEqual([]);
  expect(requests).toEqual([]);
  expect(await repo.clearSchedules(['c1', 'c2'])).toEqual(['c1', 'c1']);
  expect(requests[0]).toMatchObject({ method: 'DELETE', path: 'schedules', query: { course_id: 'in.(c1,c2)' } });
});

it('ตารางสอนแตกเป็นแถวละคาบ วิชาที่ยังไม่มีคาบไม่ขึ้น', async () => {
  const { db } = fakeDb(() => [
    { code: 'CS1', name: 'ก', section: null, schedules: [
      { weekday: 1, start_time: '09:00:00', end_time: '12:00:00', rooms: { name: '593' } },
      { weekday: 3, start_time: '13:30:00', end_time: '16:30:00', rooms: null },
    ] },
    { code: 'CS2', name: 'ข', section: '2', schedules: [] },
  ]);
  expect(await new TimetablesRepo(db).teachingRows('t1')).toEqual([
    { courseCode: 'CS1', courseName: 'ก', section: '', weekday: 1, startTime: '09:00', endTime: '12:00', roomName: '593' },
    { courseCode: 'CS1', courseName: 'ก', section: '', weekday: 3, startTime: '13:30', endTime: '16:30', roomName: '' },
  ]);
});

it('นักศึกษาที่มีวิชานี้ในตาราง ดึงครบทุกหน้า', async () => {
  const rows = Array.from({ length: 1100 }, (_, n) => ({ user_id: `u${n}`, student_code: String(n), rows: [], ownership_proof: 'p' }));
  const { db, requests } = fakeDb((request) => page(rows, request));
  const students = await new TimetablesRepo(db).savedWith(['CS1']);
  expect(students).toHaveLength(1100);
  expect(students[1099]).toEqual({ userId: 'u1099', studentCode: '1099', rows: [], ownershipProof: 'p' });
  expect(requests.map(({ query }) => query.offset)).toEqual(['0', '500', '1000']);
});

it('หาวิชาที่รหัสตรงแม้พิมพ์คนละแบบ และดูครบทุกหน้า', async () => {
  const course = (id: string, code: string) => ({
    id, code, name: 'ก', section: null, users: null, schedules: [{ weekday: 1, start_time: '09:00:00', end_time: '12:00:00' }],
  });
  const rows = [...Array.from({ length: 600 }, (_, n) => course(`x${n}`, `ZZ${n}`)), course('c1', ' cs 101 ')];
  const { db } = fakeDb((request) => page(rows, request));
  expect(await new TimetablesRepo(db).candidates(['CS101'])).toEqual([
    { id: 'c1', code: ' cs 101 ', name: 'ก', section: null, teacherName: '', schedules: [{ weekday: 1, startTime: '09:00', endTime: '12:00' }] },
  ]);
});

it('รหัสของวิชาที่เลือก', async () => {
  const { db, requests } = fakeDb(() => [{ code: 'CS1' }]);
  expect(await new TimetablesRepo(db).courseCodes(['c1'])).toEqual(['CS1']);
  expect(requests[0].query.id).toBe('in.(c1)');
});
