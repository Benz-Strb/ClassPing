import type { SupabaseClient } from '@supabase/supabase-js';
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
