import { dbFails, fakeDb } from '../../test/fixtures/fake-db.js';
import { SupabaseEnrollmentRepo } from './enrollment.repo.js';

it('อ่านค่าใบหน้าที่ฐานข้อมูลส่งมาเป็นข้อความหรือเป็นตัวเลขก็ได้', async () => {
  const { db } = fakeDb(() => [
    { pose: 'front', image_path: 'u1/a.jpg', embedding: '[0.5,-0.25]', model: 'm1' },
    { pose: 'left', image_path: 'u1/b.jpg', embedding: [1, 2], model: 'm1' },
  ]);
  expect(await new SupabaseEnrollmentRepo(db).listByUser('u1')).toEqual([
    { pose: 'front', imagePath: 'u1/a.jpg', embedding: [0.5, -0.25], model: 'm1' },
    { pose: 'left', imagePath: 'u1/b.jpg', embedding: [1, 2], model: 'm1' },
  ]);
});

it('ถ่ายท่าเดิมใหม่ทับท่าเดิมของคนเดิม', async () => {
  const { db, requests } = fakeDb(() => new Response(null, { status: 201 }));
  await new SupabaseEnrollmentRepo(db).savePose('u1', { pose: 'front', imagePath: 'u1/a.jpg', embedding: [0.5, 1], model: 'm1' });
  expect(requests[0]).toMatchObject({
    query: { on_conflict: 'user_id,pose' },
    body: { user_id: 'u1', pose: 'front', embedding: '[0.5,1]', image_path: 'u1/a.jpg', model: 'm1' },
  });
});

it.each([[undefined, undefined], ['front' as const, 'neq.front']])('ลบใบหน้าของคนเดียว เก็บท่า %s ไว้', async (keep, pose) => {
  const { db, requests } = fakeDb(() => [{ image_path: 'u1/a.jpg' }]);
  expect(await new SupabaseEnrollmentRepo(db).deleteByUser('u1', keep)).toEqual(['u1/a.jpg']);
  expect(requests[0]).toMatchObject({ method: 'DELETE', query: { user_id: 'eq.u1' } });
  expect(requests[0].query.pose).toBe(pose);
});

it('รูปเก็บในที่เก็บของใบหน้า ไม่มีรูปให้ลบก็ไม่ยิง', async () => {
  const { db, requests } = fakeDb(({ path }) => (path.startsWith('object/list') ? [{ name: 'a.jpg' }] : { Key: 'x' }));
  const repo = new SupabaseEnrollmentRepo(db);
  await repo.removeImages([]);
  expect(requests).toEqual([]);
  await repo.uploadImage('u1/a.jpg', Buffer.from('x'), 'image/jpeg');
  await repo.removeImages(['u1/a.jpg']);
  expect(await repo.listImages('u1')).toEqual(['u1/a.jpg']);
  expect(requests.map(({ method, path }) => [method, path])).toEqual([
    ['POST', 'object/faces/u1/a.jpg'], ['DELETE', 'object/faces'], ['POST', 'object/list/faces'],
  ]);
});

describe('หาหน้าซ้ำกับบัญชีอื่น', () => {
  it('เทียบเฉพาะคนอื่นที่ยืนยันบัตรแล้วและใช้โมเดลเดียวกัน', async () => {
    const { db, requests } = fakeDb(({ path }) =>
      path === 'users' ? [{ id: 'u2' }, { id: 'u3' }] : [{ embedding: '[1,0]' }, { embedding: [0, 1] }],
    );
    expect(await new SupabaseEnrollmentRepo(db).verifiedEmbeddings('u1', 'm1', 50, 50)).toEqual({ users: 2, embeddings: [[1, 0], [0, 1]] });
    expect(requests[0].query).toMatchObject({ id: 'neq.u1', identity_verified_at: 'not.is.null', offset: '50', limit: '50' });
    expect(requests[1].query).toMatchObject({ user_id: 'in.(u2,u3)', model: 'eq.m1' });
  });

  it('หมดคนแล้วไม่ถามใบหน้าต่อ', async () => {
    const { db, requests } = fakeDb(() => []);
    expect(await new SupabaseEnrollmentRepo(db).verifiedEmbeddings('u1', 'm1', 0, 50)).toEqual({ users: 0, embeddings: [] });
    expect(requests).toHaveLength(1);
  });

  it('อ่านใบหน้าไม่ได้ต้องไม่ถือว่าไม่ซ้ำ', async () => {
    const { db } = fakeDb(({ path }) => (path === 'users' ? [{ id: 'u2' }] : dbFails()));
    await expect(new SupabaseEnrollmentRepo(db).verifiedEmbeddings('u1', 'm1', 0, 50)).rejects.toMatchObject({ code: 'DB_UNAVAILABLE' });
  });
});

it.each([[[{ id: 'u1' }], true], [[], false]])('มีผู้ใช้นี้ไหม %o', async (found, expected) => {
  const { db } = fakeDb(() => found);
  expect(await new SupabaseEnrollmentRepo(db).userExists('u1')).toBe(expected);
});
