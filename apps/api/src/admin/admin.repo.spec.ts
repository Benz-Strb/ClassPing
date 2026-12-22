import type { SupabaseClient } from '@supabase/supabase-js';
import { mergeViews, SupabaseAdminRepo } from './admin.repo.js';
import { SupabaseCatalogRepo } from './catalog.repo.js';

describe('admin database safety boundaries', () => {
  it('maps last-admin rejection from the locking database function to 409', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: { message: 'LAST_ADMIN' } });
    const from = vi.fn();
    const repo = new SupabaseAdminRepo({ rpc, from } as unknown as SupabaseClient);
    await expect(repo.updateUserRole('user', 'teacher')).rejects.toMatchObject({
      status: 409,
      code: 'LAST_ADMIN',
    });
    expect(rpc).toHaveBeenCalledWith('admin_change_user_role', {
      target_id: 'user',
      next_role: 'teacher',
    });
    expect(from).not.toHaveBeenCalled();
  });
  it('pages through every user instead of stopping at 1000 rows', async () => {
    const row = (n: number) => ({
      id: `u${n}`,
      email: `e${n}`,
      full_name: null,
      role: 'student',
      student_id: null,
      face_profiles: [],
    });
    const all = Array.from({ length: 2300 }, (_, n) => row(n));
    const range = vi.fn(async (from: number, to: number) => ({
      data: all.slice(from, to + 1),
      error: null,
    }));
    const query = { order: vi.fn(() => query), range };
    const from = vi.fn(() => ({ select: () => query }));
    const repo = new SupabaseAdminRepo({ from } as unknown as SupabaseClient);
    await expect(repo.listUsers()).resolves.toHaveLength(2300);
    expect(range).toHaveBeenCalledTimes(4);
  });
  it('video views: ช่วงเวลาไทย เรียงใหม่สุด แบ่งหน้าเกิน 1000 และบอกว่าเป็นผู้สอนหรือไม่', async () => {
    const row = (n: number, userId: string) => ({
      session_id: `s${n}`,
      created_at: `2026-11-05T0${n % 10}:00:00Z`,
      kind: 'live',
      user_id: userId,
      users: { full_name: null, email: `${userId}@x` },
      sessions: {
        starts_at: 'a',
        ends_at: 'b',
        kind: 'exam',
        title: 'กลางภาค',
        courses: { code: 'CS1', name: 'x', teacher_id: 't1' },
        rooms: { name: 'R1' },
        session_proctors: [{ user_id: 'p1' }],
      },
    });
    const all = Array.from({ length: 1500 }, (_, n) => row(n, ['t1', 'p1', 'other'][n % 3]));
    const range = vi.fn(async (from: number, to: number) => ({
      data: all.slice(from, to + 1),
      error: null,
    }));
    const query: Record<string, unknown> = { range };
    for (const m of ['gte', 'lt', 'order']) query[m] = vi.fn(() => query);
    const from = vi.fn(() => ({ select: () => query }));
    const repo = new SupabaseAdminRepo({ from } as unknown as SupabaseClient);
    const result = await repo.listVideoViews(
      '2026-11-05T00:00:00+07:00',
      '2026-11-06T00:00:00+07:00',
    );
    expect(from).toHaveBeenCalledWith('video_views');
    expect(query.gte).toHaveBeenCalledWith('created_at', '2026-11-05T00:00:00+07:00');
    expect(query.lt).toHaveBeenCalledWith('created_at', '2026-11-06T00:00:00+07:00');
    expect(query.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(result).toHaveLength(1500);
    expect(range).toHaveBeenCalledTimes(3);
    expect(result.slice(0, 3).map((r) => r.isTeacherOfCourse)).toEqual([true, true, false]);
    expect(result[0]).toMatchObject({
      courseCode: 'CS1',
      roomName: 'R1',
      sessionKind: 'exam',
      sessionTitle: 'กลางภาค',
    });
  });
  it('video views: ดูต่อเนื่องคนเดียวกันคาบเดียวกันรวมเป็นแถวเดียว ห่างเกิน 5 นาทีหรือคนละแบบแยกแถว', () => {
    const view = (at: string, userId = 'u1', kind = 'live', sessionId = 's1') => ({
      viewedAt: at,
      until: at,
      kind,
      userId,
      sessionId,
    });
    const rows = [
      view('2026-11-06T10:42:40Z'),
      view('2026-11-06T10:42:34Z'),
      view('2026-11-06T10:40:00Z'),
      view('2026-11-06T10:30:00Z'),
      view('2026-11-06T10:29:00Z', 'u1', 'playback'),
      view('2026-11-06T10:28:00Z', 'u2'),
    ];
    expect(mergeViews(rows).map((r) => [r.viewedAt, r.until, r.kind, r.userId])).toEqual([
      ['2026-11-06T10:40:00Z', '2026-11-06T10:42:40Z', 'live', 'u1'],
      ['2026-11-06T10:30:00Z', '2026-11-06T10:30:00Z', 'live', 'u1'],
      ['2026-11-06T10:29:00Z', '2026-11-06T10:29:00Z', 'playback', 'u1'],
      ['2026-11-06T10:28:00Z', '2026-11-06T10:28:00Z', 'live', 'u2'],
    ]);
  });

  it('video views: สองคนดูพร้อมกัน แถวสลับกันก็ยังรวมเป็นคนละแถวเดียว', () => {
    const view = (at: string, userId: string) => ({
      viewedAt: at,
      until: at,
      kind: 'live',
      userId,
      sessionId: 's1',
    });
    const rows = [
      view('2026-11-06T10:03:00Z', 'u1'),
      view('2026-11-06T10:02:00Z', 'u2'),
      view('2026-11-06T10:01:00Z', 'u1'),
      view('2026-11-06T10:00:00Z', 'u2'),
    ];
    expect(mergeViews(rows).map((r) => [r.userId, r.viewedAt, r.until])).toEqual([
      ['u1', '2026-11-06T10:01:00Z', '2026-11-06T10:03:00Z'],
      ['u2', '2026-11-06T10:00:00Z', '2026-11-06T10:02:00Z'],
    ]);
  });

  it('inserts the whole catalog import in one statement and reports duplicate conflicts', async () => {
    const select = vi.fn().mockResolvedValue({ error: { code: '23505' } });
    const insert = vi.fn(() => ({ select }));
    const from = vi.fn(() => ({ insert }));
    const repo = new SupabaseCatalogRepo({ from } as unknown as SupabaseClient);
    const row = {
      code: 'CS',
      name: 'CS',
      year: 2569,
      category: null,
      url: null,
      content: '',
      active: true,
    };
    await expect(repo.insert('curricula', [row, { ...row, code: 'IT' }])).rejects.toMatchObject({
      status: 409,
      code: 'CATALOG_EXISTS',
    });
    expect(from).toHaveBeenCalledWith('admin_catalog');
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith([
      { ...row, kind: 'curricula' },
      { ...row, code: 'IT', kind: 'curricula' },
    ]);
  });
});

// ฐานข้อมูลปลอมของตารางโซน: เก็บแถวจริง ล้มได้ตามขั้นที่กำหนด
function zoneDb(failOn: string[] = []) {
  let nextId = 0;
  const db = {
    restPreset: 'old-rest' as string | null,
    zones: [{ id: 'z-old', camera_id: 'cam1', position: 0, name: 'เดิม', wide_preset: '1' }] as {
      id: string;
      camera_id: string;
      position: number;
      name: string;
      wide_preset: string;
    }[],
    zooms: [
      {
        id: 'p-old',
        zone_id: 'z-old',
        position: 0,
        name: 'ซูมเดิม',
        preset: '2',
        x1: 0,
        y1: 0,
        x2: 0.5,
        y2: 0.5,
      },
    ] as Record<string, unknown>[],
    ops: [] as string[],
  };
  const fail = (op: string) => {
    db.ops.push(op);
    const i = failOn.indexOf(op);
    if (i === -1) return null;
    failOn.splice(i, 1);
    return { message: 'boom' };
  };
  const from = (table: string) => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({
          data: {
            rest_preset: db.restPreset,
            camera_zones: db.zones.map((z) => ({
              ...z,
              camera_zoom_presets: db.zooms.filter((p) => p.zone_id === z.id),
            })),
          },
          error: null,
        }),
      }),
    }),
    delete: () => ({
      eq: async (_col: string, cameraId: string) => {
        const error = fail(`delete ${table}`);
        if (!error) {
          const gone = new Set(db.zones.filter((z) => z.camera_id === cameraId).map((z) => z.id));
          db.zones = db.zones.filter((z) => !gone.has(z.id));
          db.zooms = db.zooms.filter((p) => !gone.has(p.zone_id as string));
        }
        return { error };
      },
    }),
    insert: (rows: Record<string, unknown>[]) => {
      const run = () => {
        const error = fail(`insert ${table}`);
        if (error) return { data: null, error };
        const saved = rows.map((r) => ({ id: `${table}-${nextId++}`, ...r }));
        if (table === 'camera_zones') db.zones.push(...(saved as never[]));
        else db.zooms.push(...saved);
        return { data: saved, error: null };
      };
      // โซนใส่แล้วขอ id กลับ (.select) ส่วน preset ซูม await ตรง ๆ
      return table === 'camera_zones' ? { select: async () => run() } : Promise.resolve(run());
    },
    update: (values: { rest_preset: string | null }) => ({
      eq: async () => {
        const error = fail(`update ${table}`);
        if (!error) db.restPreset = values.rest_preset;
        return { error };
      },
    }),
  });
  return { db, client: { from } as unknown as SupabaseClient };
}

describe('replaceZones (เขียนทั้งชุด ล้มกลางทางคืนชุดเดิม)', () => {
  const next = {
    restPreset: '9',
    zones: [
      {
        name: 'ซ้าย',
        widePreset: '1',
        zooms: [{ name: 'หลัง', preset: '3', rect: { x1: 0.1, y1: 0.2, x2: 0.6, y2: 0.7 } }],
      },
      { name: 'ขวา', widePreset: '4', zooms: [] },
    ],
  };

  it('ลบของเดิม ใส่โซนใหม่ตามลำดับ และตั้ง preset พัก', async () => {
    const { db, client } = zoneDb();
    await new SupabaseAdminRepo(client).replaceZones('cam1', next);
    expect(db.restPreset).toBe('9');
    expect(db.zones.map((z) => [z.position, z.name, z.wide_preset])).toEqual([
      [0, 'ซ้าย', '1'],
      [1, 'ขวา', '4'],
    ]);
    expect(db.zooms).toEqual([
      expect.objectContaining({
        zone_id: db.zones[0].id,
        position: 0,
        preset: '3',
        x1: 0.1,
        y2: 0.7,
      }),
    ]);
  });

  it('ใส่ preset ซูมไม่สำเร็จ คืนโซนและ preset พักชุดเดิม แล้วตอบ 503', async () => {
    const { db, client } = zoneDb(['insert camera_zoom_presets']);
    await expect(new SupabaseAdminRepo(client).replaceZones('cam1', next)).rejects.toMatchObject({
      status: 503,
      code: 'DB_UNAVAILABLE',
    });
    expect(db.restPreset).toBe('old-rest');
    expect(db.zones.map((z) => [z.position, z.name, z.wide_preset])).toEqual([[0, 'เดิม', '1']]);
    expect(db.zooms).toEqual([
      expect.objectContaining({ zone_id: db.zones[0].id, name: 'ซูมเดิม', preset: '2', x2: 0.5 }),
    ]);
  });

  it('ใส่โซนไม่สำเร็จก็คืนชุดเดิม', async () => {
    const { db, client } = zoneDb(['insert camera_zones']);
    await expect(new SupabaseAdminRepo(client).replaceZones('cam1', next)).rejects.toMatchObject({
      status: 503,
    });
    expect(db.zones.map((z) => z.name)).toEqual(['เดิม']);
    expect(db.zooms).toHaveLength(1);
  });
});
