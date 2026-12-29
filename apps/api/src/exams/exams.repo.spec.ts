import type { SupabaseClient } from '@supabase/supabase-js';
import { dbFails, fakeDb as realDb } from '../../test/fixtures/fake-db.js';
import { SupabaseExamsRepo } from './exams.repo.js';

function fakeDb(rows: string[], failWrite = false) {
  let users = [...rows];
  const db = {
    from: () => ({
      upsert: async (items: { user_id: string }[]) => {
        if (failWrite) return { error: { message: 'down' } };
        users = [...new Set([...users, ...items.map((i) => i.user_id)])];
        return { error: null };
      },
      delete: () => {
        let keep: string[] = [];
        const q = {
          eq: () => q,
          not: (_c: string, _op: string, list: string) => {
            keep = list.slice(1, -1).split(',');
            return q;
          },
          then: (done: (value: { error: null }) => void) => {
            users = users.filter((u) => keep.includes(u));
            done({ error: null });
          },
        };
        return q;
      },
    }),
  } as unknown as SupabaseClient;
  return { repo: new SupabaseExamsRepo(db), users: () => users };
}

describe('SupabaseExamsRepo.setProctors', () => {
  it('เปลี่ยนชุดคนคุมสอบให้ตรงกับที่เลือก', async () => {
    const { repo, users } = fakeDb(['a', 'b']);
    await repo.setProctors('exam', ['b', 'c']);
    expect(users()).toEqual(['b', 'c']);
  });

  it('ไม่เลือกใครเลย เอาคนเดิมออกหมด', async () => {
    const { repo, users } = fakeDb(['a', 'b']);
    await repo.setProctors('exam', []);
    expect(users()).toEqual([]);
  });

  it('บันทึกคนใหม่ไม่สำเร็จ คนเดิมยังอยู่', async () => {
    const { repo, users } = fakeDb(['a'], true);
    await expect(repo.setProctors('exam', ['b'])).rejects.toBeDefined();
    expect(users()).toEqual(['a']);
  });
});

describe('คาบสอบ', () => {
  const startsAt = new Date('2027-01-04T02:00:00Z');
  const endsAt = new Date('2027-01-04T05:00:00Z');
  const exam = {
    courseId: 'c1', title: 'กลางภาค', onDate: '2027-01-04', startsAt, endsAt, roomId: 'r1',
    lateAfterMin: 15, absentAfterMin: null, outOfRoomLimitMin: 10,
  };
  const columns = {
    title: 'กลางภาค', on_date: '2027-01-04', starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), room_id: 'r1',
    late_after_min: 15, absent_after_min: null, out_of_room_limit_min: 10,
  };
  const row = { id: 's1', course_id: 'c1', ...columns, rooms: { name: '593' }, session_proctors: [{ users: { id: 'u1', full_name: null, email: 'a@x' } }, { users: null }] };

  it('อ่านพร้อมคนคุมสอบ บัญชีที่ถูกลบไปแล้วไม่ขึ้น', async () => {
    const { db, requests } = realDb(({ query }) => (query.id ? [] : [row]));
    const repo = new SupabaseExamsRepo(db);
    expect(await repo.listByCourse('c1')).toEqual([{ ...exam, id: 's1', roomName: '593', proctors: [{ id: 'u1', name: null, email: 'a@x' }] }]);
    expect(requests[0].query).toMatchObject({ kind: 'eq.exam', course_id: 'eq.c1', cancelled_at: 'is.null' });
    expect(await repo.findById('s9')).toBeNull();
  });

  it('สร้างคาบสอบพร้อมคนคุม และแก้โดยไม่ย้ายวิชา', async () => {
    const { db, requests } = realDb(({ path, method }) => (path === 'sessions' && method === 'POST' ? { id: 's1' } : new Response(null, { status: 204 })));
    const repo = new SupabaseExamsRepo(db);
    expect(await repo.insert(exam, ['u1'])).toBe('s1');
    expect(requests[0].body).toEqual({ kind: 'exam', course_id: 'c1', ...columns });
    await repo.update('s1', exam);
    expect(requests.at(-1)).toMatchObject({ method: 'PATCH', query: { id: 'eq.s1' }, body: columns });
    expect(requests.at(-1)?.body).not.toHaveProperty('course_id');
  });

  it('ใส่คนคุมไม่สำเร็จ ลบคาบสอบที่เพิ่งสร้างทิ้ง', async () => {
    const { db, requests } = realDb(({ path }) => (path === 'sessions' ? { id: 's1' } : dbFails()));
    await expect(new SupabaseExamsRepo(db).insert(exam, ['u1'])).rejects.toMatchObject({ code: 'DB_UNAVAILABLE' });
    expect(requests.at(-1)).toMatchObject({ method: 'DELETE', path: 'sessions', query: { id: 'eq.s1' } });
  });

  it.each([[[{ id: 'q1' }], 'PATCH'], [[], 'DELETE']])('ลบคาบสอบที่มีใบลา %o ใช้ %s', async (leave, method) => {
    const { db, requests } = realDb(({ path }) => (path === 'leave_requests' ? leave : new Response(null, { status: 204 })));
    await new SupabaseExamsRepo(db).remove('s1');
    expect(requests[1]).toMatchObject({ method, path: 'sessions', query: { id: 'eq.s1', kind: 'eq.exam' } });
  });

  it('รายชื่ออาจารย์ที่เลือกคุมสอบได้', async () => {
    const { db, requests } = realDb(({ query }) => (query.role ? [{ id: 'u1', full_name: 'ก', email: 'a@x' }] : [{ id: 'u1', role: 'teacher' }]));
    const repo = new SupabaseExamsRepo(db);
    expect(await repo.listTeachers()).toEqual([{ id: 'u1', name: 'ก', email: 'a@x' }]);
    expect(requests[0].query.role).toBe('eq.teacher');
    expect(await repo.findUsers(['u1'])).toEqual([{ id: 'u1', role: 'teacher' }]);
  });
});
