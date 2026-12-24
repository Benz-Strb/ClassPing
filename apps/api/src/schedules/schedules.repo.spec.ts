import { expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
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
