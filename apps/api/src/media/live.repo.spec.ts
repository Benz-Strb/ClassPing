import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseLiveRepo } from './live.repo.js';

const sessionRow = {
  id: 's1',
  kind: 'class',
  title: null,
  course_id: 'c1',
  room_id: 'r1',
  starts_at: '2026-11-26T02:00:00Z',
  ends_at: '2026-11-26T05:00:00Z',
  cancelled_at: null,
  courses: { code: 'CS101', name: 'x', teacher_id: 't1' },
  rooms: { name: 'ห้อง 1' },
  session_proctors: [],
};

function repoWith(cameras: { id: string; room_id: string; kind: string }[]) {
  const db = {
    from: (table: string) => ({
      select: () =>
        table === 'sessions'
          ? { eq: () => ({ maybeSingle: async () => ({ data: sessionRow, error: null }) }) }
          : { in: async () => ({ data: cameras, error: null }) },
    }),
  } as unknown as SupabaseClient;
  return new SupabaseLiveRepo(db);
}

describe('SupabaseLiveRepo กล้องของคาบ', () => {
  it('live_view_front_uses_overview_camera: ห้องที่มี overview ภาพหน้าห้องคือ overview', async () => {
    const repo = repoWith([
      { id: 'board', room_id: 'r1', kind: 'front' },
      { id: 'wide', room_id: 'r1', kind: 'overview' },
      { id: 'door', room_id: 'r1', kind: 'door' },
    ]);
    await expect(repo.session('s1')).resolves.toMatchObject({
      cameraId: 'wide',
      doorCameraId: 'door',
      hasOverview: true,
    });
  });

  it('ห้องไม่มี overview ใช้ front เหมือนเดิม', async () => {
    const repo = repoWith([{ id: 'cam', room_id: 'r1', kind: 'front' }]);
    await expect(repo.session('s1')).resolves.toMatchObject({
      cameraId: 'cam',
      doorCameraId: null,
      hasOverview: false,
    });
  });
});
