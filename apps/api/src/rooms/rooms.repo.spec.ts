import { fakeDb } from '../../test/fixtures/fake-db.js';
import { RoomsRepo } from './rooms.repo.js';

it('รายการห้องเรียงตามชื่อ และห้องที่ไม่มีได้ null', async () => {
  const { db, requests } = fakeDb(({ query }) => (query.id ? [] : [{ id: 'r1', name: '593' }]));
  const repo = new RoomsRepo(db);
  expect(await repo.list()).toEqual([{ id: 'r1', name: '593' }]);
  expect(await repo.findById('r2')).toBeNull();
  expect(requests[0].query.order).toBe('name.asc');
});
