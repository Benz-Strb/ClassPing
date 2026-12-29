import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseCameraRepo } from './camera.repo.js';
import { fakeDb as realDb } from '../../test/fixtures/fake-db.js';

// ของปลอมที่จดทุก filter ที่ถูกเรียก แล้วคืนผลที่กำหนดตอน await
function recordingDb(result: { data: unknown; error?: unknown }) {
  const calls: [string, unknown[]][] = [];
  const q: Record<string, unknown> = {};
  for (const name of ['select', 'eq', 'is', 'lte', 'gt', 'order', 'limit']) {
    q[name] = (...args: unknown[]) => (calls.push([name, args]), q);
  }
  q.maybeSingle = async () => ({ data: result.data, error: result.error ?? null });
  return { db: { from: () => q } as unknown as SupabaseClient, calls };
}

describe('SupabaseCameraRepo.liveSession', () => {
  it('คาบจบแล้ว (ends_at <= now) ไม่นับ: กรอง ends_at > now และ starts_at <= opensBy', async () => {
    const { db, calls } = recordingDb({ data: null });
    const opensBy = new Date('2026-10-22T02:10:00Z');
    const now = new Date('2026-10-22T05:00:00Z');
    await expect(new SupabaseCameraRepo(db).liveSession('r1', opensBy, now)).resolves.toBeNull();
    expect(calls).toContainEqual(['gt', ['ends_at', now.toISOString()]]);
    expect(calls).toContainEqual(['lte', ['starts_at', opensBy.toISOString()]]);
    expect(calls).toContainEqual(['eq', ['room_id', 'r1']]);
    // คาบที่ถูกลบกล้องต้องไม่เปิด
    expect(calls).toContainEqual(['is', ['cancelled_at', null]]);
  });
});

describe('SupabaseCameraRepo.zones', () => {
  it('อ่านโซนและกรอบซูมในคำสั่งเดียว เรียงตาม position', async () => {
    const { db, calls } = recordingDb({
      data: {
        rest_preset: '9',
        camera_zones: [
          {
            position: 2,
            name: 'ขวา',
            wide_preset: '3',
            camera_zoom_presets: [],
          },
          {
            position: 1,
            name: 'ซ้าย',
            wide_preset: '1',
            camera_zoom_presets: [
              { position: 2, name: 'หลัง', preset: '5', x1: 0.5, y1: 0, x2: 1, y2: 0.4 },
              { position: 1, name: 'หน้า', preset: '2', x1: 0, y1: 0.5, x2: 0.5, y2: 1 },
            ],
          },
        ],
      },
    });
    await expect(new SupabaseCameraRepo(db).zones('cam1')).resolves.toEqual({
      restPreset: '9',
      zones: [
        {
          name: 'ซ้าย',
          widePreset: '1',
          zooms: [
            { name: 'หน้า', preset: '2', rect: { x1: 0, y1: 0.5, x2: 0.5, y2: 1 } },
            { name: 'หลัง', preset: '5', rect: { x1: 0.5, y1: 0, x2: 1, y2: 0.4 } },
          ],
        },
        { name: 'ขวา', widePreset: '3', zooms: [] },
      ],
    });
    expect(calls).toContainEqual(['eq', ['id', 'cam1']]);
    expect(calls.filter(([name]) => name === 'select')).toHaveLength(1);
  });

  it('ไม่มีกล้องได้โซนว่าง', async () => {
    const { db } = recordingDb({ data: null });
    await expect(new SupabaseCameraRepo(db).zones('cam1')).resolves.toEqual({
      restPreset: null,
      zones: [],
    });
  });
});

describe('SupabaseCameraRepo.sessionRules', () => {
  it('ได้เกณฑ์ของคาบและของวิชาจากคำสั่งเดียว', async () => {
    const { db, calls } = recordingDb({
      data: {
        kind: 'exam',
        late_after_min: 5,
        absent_after_min: 40,
        out_of_room_limit_min: null,
        courses: {
          attendance_rules: { late_after_min: 15, absent_after_min: 30, out_of_room_limit_min: 10 },
        },
      },
    });
    await expect(new SupabaseCameraRepo(db).sessionRules('s1')).resolves.toEqual({
      session: { kind: 'exam', lateAfterMin: 5, absentAfterMin: 40, outOfRoomLimitMin: null },
      course: { lateAfterMin: 15, absentAfterMin: 30, outOfRoomLimitMin: 10 },
    });
    expect(calls).toContainEqual(['eq', ['id', 's1']]);
  });

  it('วิชาไม่มีแถวเกณฑ์ (หรือได้มาเป็น array ว่าง) course เป็น null', async () => {
    for (const attendance_rules of [null, []]) {
      const { db } = recordingDb({
        data: {
          kind: 'class',
          late_after_min: null,
          absent_after_min: null,
          out_of_room_limit_min: null,
          courses: { attendance_rules },
        },
      });
      await expect(new SupabaseCameraRepo(db).sessionRules('s1')).resolves.toMatchObject({
        course: null,
      });
    }
  });

  it('ไม่มีคาบได้ null', async () => {
    const { db } = recordingDb({ data: null });
    await expect(new SupabaseCameraRepo(db).sessionRules('s1')).resolves.toBeNull();
  });
});

describe('กล้องกับฐานข้อมูล', () => {
  it('หากล้องจากโทเคนหรือ id โทเคนผิดได้ null', async () => {
    const { db } = realDb(({ query }) => (query.token_hash === 'eq.ถูก' || query.id ? [{ id: 'cam1', room_id: 'r1', kind: 'door' }] : []));
    const repo = new SupabaseCameraRepo(db);
    const camera = { id: 'cam1', roomId: 'r1', kind: 'door' };
    expect(await repo.findByTokenHash('ถูก')).toEqual(camera);
    expect(await repo.findByTokenHash('ผิด')).toBeNull();
    expect(await repo.findById('cam1')).toEqual(camera);
  });

  it.each([[[{ id: 'cam2' }], true], [[], false]])('ห้องมีกล้องภาพรวมไหม %o', async (rows, expected) => {
    const { db, requests } = realDb(() => rows);
    expect(await new SupabaseCameraRepo(db).roomHasOverview('r1')).toBe(expected);
    expect(requests[0].query).toMatchObject({ room_id: 'eq.r1', kind: 'eq.overview' });
  });

  it('บันทึกเวลาที่เห็นล่าสุดเฉพาะกล้องตัวนั้น', async () => {
    const { db, requests } = realDb(() => new Response(null, { status: 204 }));
    await new SupabaseCameraRepo(db).touch('cam1', new Date('2027-01-04T02:00:00Z'));
    expect(requests[0]).toMatchObject({ method: 'PATCH', query: { id: 'eq.cam1' }, body: { last_seen_at: '2027-01-04T02:00:00.000Z' } });
  });

  it('คาบที่กำลังเรียนไม่นับคาบที่ลบแล้ว', async () => {
    const row = { id: 's1', starts_at: '2027-01-04T02:00:00Z', ends_at: '2027-01-04T05:00:00Z', courses: null };
    const { db, requests } = realDb(() => [row]);
    const at = new Date('2027-01-04T02:10:00Z');
    expect(await new SupabaseCameraRepo(db).liveSession('r1', at, at)).toEqual({
      id: 's1', courseCode: '', courseName: '', startsAt: new Date(row.starts_at), endsAt: new Date(row.ends_at),
    });
    expect(requests[0].query).toMatchObject({ room_id: 'eq.r1', cancelled_at: 'is.null', order: 'starts_at.asc', limit: '1' });
  });
});
