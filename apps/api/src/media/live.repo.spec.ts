import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseLiveRepo } from './live.repo.js';
import { fakeDb as realDb } from '../../test/fixtures/fake-db.js';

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

describe('วิดีโอกับฐานข้อมูล', () => {
  it('ไม่มีคาบได้ null และวันนั้นไม่มีคาบไม่ถามกล้อง', async () => {
    const { db, requests } = realDb(() => []);
    const repo = new SupabaseLiveRepo(db);
    expect(await repo.session('s1')).toBeNull();
    expect(await repo.sessionsOnDate('2027-01-04')).toEqual([]);
    expect(requests.map(({ path }) => path)).toEqual(['sessions', 'sessions']);
    expect(requests[1].query).toMatchObject({ on_date: 'eq.2027-01-04', cancelled_at: 'is.null' });
  });

  it('คาบก่อนหน้าในห้องที่ถูกลบกลางทาง นับถึงเวลาที่ลบ', async () => {
    const { db } = realDb(() => [
      { ends_at: '2027-01-04T05:00:00Z', cancelled_at: '2027-01-04T03:00:00Z' }, { ends_at: '2027-01-04T04:00:00Z', cancelled_at: null },
    ]);
    const at = new Date('2027-01-04T06:00:00Z');
    expect(await new SupabaseLiveRepo(db).previousEndInRoom('r1', at, at)).toEqual(new Date('2027-01-04T04:00:00Z'));
  });

  it('จดว่าใครเปิดดู', async () => {
    const { db, requests } = realDb(() => new Response(null, { status: 201 }));
    await new SupabaseLiveRepo(db).logView('s1', 'u1', 'download');
    expect(requests[0]).toMatchObject({ path: 'video_views', body: { session_id: 's1', user_id: 'u1', kind: 'download' } });
  });
});
