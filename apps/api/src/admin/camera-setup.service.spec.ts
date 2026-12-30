import type {
  CameraIdentity,
  CameraRepo,
  CameraZones,
  LiveSession,
} from '../camera/camera.repo.js';
import type { CameraService } from '../camera/camera.service.js';
import { SetupCommands } from '../camera/setup-commands.js';
import type { AdminRepo } from './admin.repo.js';
import { CameraSetupService } from './camera-setup.service.js';

const NOW = new Date('2026-11-26T02:10:00Z');
const FRONT = '11111111-1111-4111-8111-111111111111';
const DOOR = '22222222-2222-4222-8222-222222222222';
const OVERVIEW = '33333333-3333-4333-8333-333333333333';
const MISSING = '44444444-4444-4444-8444-444444444444';

const cameras: Record<string, CameraIdentity> = {
  [FRONT]: { id: FRONT, roomId: 'r1', kind: 'front' },
  [DOOR]: { id: DOOR, roomId: 'r1', kind: 'door' },
  [OVERVIEW]: { id: OVERVIEW, roomId: 'r1', kind: 'overview' },
};

const live: LiveSession = {
  id: 's1',
  courseCode: 'CS101',
  courseName: 'ทดสอบ',
  startsAt: new Date('2026-11-26T02:00:00Z'),
  endsAt: new Date('2026-11-26T05:00:00Z'),
};

const rect = { x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.6 };
const validBody = {
  restPreset: '9',
  zones: [
    { name: 'ซ้าย', widePreset: '1', zooms: [{ name: 'หลัง', preset: '2', rect }] },
    { name: 'ขวา', widePreset: '4' },
  ],
};

function setup(opts: { live?: LiveSession | null; until?: Date | null; write?: () => Promise<void> } = {}) {
  const saved: { cameraId: string; next: CameraZones }[] = [];
  const stored: CameraZones = { restPreset: null, zones: [] };
  const cameraRepo = {
    findById: async (id: string) => cameras[id] ?? null,
    zones: async () => stored,
  } as unknown as CameraRepo;
  const adminRepo = {
    replaceZones: async (cameraId: string, next: CameraZones) => {
      await opts.write?.();
      saved.push({ cameraId, next });
    },
  } as unknown as AdminRepo;
  const cameraService = {
    liveSessionFor: async () => (opts.live === undefined ? live : opts.live),
    checkinUntil: async () => (opts.until === undefined ? null : opts.until),
  } as unknown as CameraService;
  const commands = new SetupCommands(() => NOW);
  const service = new CameraSetupService(cameraRepo, adminRepo, commands, cameraService, () => NOW);
  const board = cameras[FRONT];
  // บอร์ดรายงานรายชื่อ preset
  const reportPresets = (tokens: string[]) => {
    const { commandId } = commands.startSetup(FRONT);
    commands.ack(
      board,
      commandId,
      { ok: true, presets: tokens.map((t) => ({ token: t, name: t })) },
      undefined,
    );
  };
  return { service, saved, commands, board, reportPresets };
}

describe('CameraSetupService', () => {
  it('บันทึกโซนพร้อมกันทำทีละชุด ชุดแรกพังไม่กระทบชุดหลัง', async () => {
    let writing = 0;
    let most = 0;
    let fail = true;
    const { service, saved } = setup({
      write: async () => {
        most = Math.max(most, ++writing);
        await new Promise((done) => setTimeout(done, 5));
        writing--;
        if (fail) { fail = false; throw new Error('db down'); }
      },
    });
    const replies = await Promise.allSettled([1, 2, 3].map(() => service.saveZones(FRONT, validBody)));
    expect(replies.map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    expect([most, saved.length]).toEqual([1, 2]);
  });

  it('กล้องที่ไม่มีได้ 404 · กล้องประตู/ภาพรวมได้ 409 NOT_FRONT_CAMERA · id ผิดรูปแบบได้ 400', async () => {
    const { service } = setup();
    await expect(service.zones(MISSING)).rejects.toMatchObject({
      status: 404,
      code: 'CAMERA_NOT_FOUND',
    });
    for (const id of [DOOR, OVERVIEW]) {
      await expect(service.zones(id)).rejects.toMatchObject({
        status: 409,
        code: 'NOT_FRONT_CAMERA',
      });
      await expect(service.startSetup(id)).rejects.toMatchObject({ code: 'NOT_FRONT_CAMERA' });
      await expect(service.goto(id, { preset: '1' })).rejects.toMatchObject({
        code: 'NOT_FRONT_CAMERA',
      });
    }
    await expect(service.zones('nope')).rejects.toMatchObject({ status: 400, code: 'BAD_REQUEST' });
  });

  it('zones_put_validates_rects_and_presets', async () => {
    const { service, saved, reportPresets } = setup();
    const bad = (body: unknown) => service.saveZones(FRONT, body);
    const zoom = (r: object) => ({
      restPreset: null,
      zones: [{ name: 'ก', widePreset: '1', zooms: [{ name: 'ซ', preset: '2', rect: r }] }],
    });
    for (const r of [
      { x1: -0.1, y1: 0, x2: 0.5, y2: 0.5 },
      { x1: 0, y1: 0, x2: 1.1, y2: 0.5 },
      { x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 },
      { x1: 0.6, y1: 0, x2: 0.5, y2: 0.5 },
      { x1: 0, y1: 0.7, x2: 0.5, y2: 0.2 },
      { x1: 0, y1: 0, x2: 0.5 },
    ]) {
      await expect(bad(zoom(r))).rejects.toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    }
    const long = 'x'.repeat(65);
    await expect(bad({ restPreset: long, zones: [] })).rejects.toMatchObject({ status: 400 });
    await expect(
      bad({ restPreset: null, zones: [{ name: long, widePreset: '1' }] }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      bad({ restPreset: null, zones: [{ name: 'ก', widePreset: '' }] }),
    ).rejects.toMatchObject({ status: 400 });
    const zones13 = Array.from({ length: 13 }, (_, i) => ({ name: `z${i}`, widePreset: '1' }));
    await expect(bad({ restPreset: null, zones: zones13 })).rejects.toMatchObject({ status: 400 });
    const zooms9 = Array.from({ length: 9 }, (_, i) => ({ name: `p${i}`, preset: '2', rect }));
    await expect(
      bad({ restPreset: null, zones: [{ name: 'ก', widePreset: '1', zooms: zooms9 }] }),
    ).rejects.toMatchObject({ status: 400 });
    expect(saved).toEqual([]);

    // บอร์ดยังไม่เคยส่งรายชื่อ preset: ไม่ตรวจว่ามีจริง
    await expect(service.saveZones(FRONT, validBody)).resolves.toEqual({
      restPreset: '9',
      zones: [
        { name: 'ซ้าย', widePreset: '1', zooms: [{ name: 'หลัง', preset: '2', rect }] },
        { name: 'ขวา', widePreset: '4', zooms: [] },
      ],
    });
    expect(saved).toHaveLength(1);
    expect(saved[0].cameraId).toBe(FRONT);

    // ส่งรายชื่อแล้ว ทุก preset ที่ใช้ต้องมีในกล้อง
    reportPresets(['1', '2', '4']);
    await expect(service.saveZones(FRONT, validBody)).rejects.toMatchObject({
      status: 400,
      code: 'UNKNOWN_PRESET',
      message: expect.stringContaining('9'),
    });
    reportPresets(['1', '2', '4', '9']);
    await expect(service.saveZones(FRONT, validBody)).resolves.toMatchObject({ restPreset: '9' });
    await expect(service.saveZones(FRONT, { zones: [] })).resolves.toEqual({
      restPreset: null,
      zones: [],
    });
    expect(saved).toHaveLength(3);
  });

  it('goto_during_patrol_409_unless_force', async () => {
    // คาบเริ่ม 09:00 เกณฑ์ขาด 30 นาที ตอนนี้ 09:10 = ยังหมุนเช็คชื่ออยู่
    const { service, commands, board } = setup({ until: new Date('2026-11-26T02:30:00Z') });
    for (const call of [
      () => service.goto(FRONT, { preset: '1' }),
      () => service.snapshot(FRONT, { preset: '1' }),
    ]) {
      await expect(call()).rejects.toMatchObject({ status: 409, code: 'PATROL_ACTIVE' });
    }
    expect(commands.poll(board).commands).toEqual([]);
    const forced = await service.goto(FRONT, { preset: '1', force: true });
    expect(forced).toMatchObject({ type: 'goto', preset: '1', status: 'queued' });
    await service.snapshot(FRONT, { preset: '2', force: true });
    expect(commands.poll(board).commands).toEqual([
      { id: forced.id, type: 'goto', preset: '1', force: true },
      expect.objectContaining({ type: 'snapshot', preset: '2', force: true }),
    ]);
  });

  it('เกณฑ์ขาดเป็น null = ห้ามสั่งทั้งคาบ · เลยเกณฑ์ขาดหรือไม่มีคาบสั่งได้', async () => {
    const whole = setup({ until: null });
    await expect(whole.service.goto(FRONT, { preset: '1' })).rejects.toMatchObject({
      code: 'PATROL_ACTIVE',
    });
    const after = setup({ until: new Date('2026-11-26T02:10:00Z') });
    await expect(after.service.goto(FRONT, { preset: '1' })).resolves.toMatchObject({
      status: 'queued',
    });
    const none = setup({ live: null });
    await expect(none.service.snapshot(FRONT, { preset: '1' })).resolves.toMatchObject({
      type: 'snapshot',
    });
  });

  it('goto/snapshot ตรวจ preset และใช้ preset ที่บอร์ดรายงานถ้ามี', async () => {
    const { service, reportPresets } = setup({ live: null });
    await expect(service.goto(FRONT, {})).rejects.toMatchObject({ status: 400 });
    await expect(service.goto(FRONT, { preset: 'x'.repeat(65) })).rejects.toMatchObject({
      status: 400,
    });
    await expect(service.goto(FRONT, { preset: '1', force: 'yes' })).rejects.toMatchObject({
      status: 400,
    });
    reportPresets(['1']);
    await expect(service.goto(FRONT, { preset: '7' })).rejects.toMatchObject({
      status: 400,
      code: 'UNKNOWN_PRESET',
    });
  });

  it('ภาพนิ่งที่ยังไม่มีได้ 404 NO_SNAPSHOT · มีแล้วได้ JPEG', async () => {
    const { service, commands, board } = setup({ live: null });
    await expect(service.snapshotImage(FRONT, '3')).rejects.toMatchObject({
      status: 404,
      code: 'NO_SNAPSHOT',
    });
    await expect(service.snapshotImage(FRONT, undefined)).rejects.toMatchObject({ status: 400 });
    const cmd = await service.snapshot(FRONT, { preset: '3' });
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 1, 2]);
    commands.ack(board, cmd.id, undefined, { buffer: jpeg, mimetype: 'image/jpeg', size: 5 });
    await expect(service.snapshotImage(FRONT, '3')).resolves.toEqual(jpeg);
    await expect(service.commands(FRONT)).resolves.toEqual([
      expect.objectContaining({ id: cmd.id, status: 'done' }),
    ]);
  });

  it('เปิดโหมดตั้งค่าแล้วบอร์ดได้คำสั่งถามรายชื่อ preset', async () => {
    const { service, commands, board } = setup();
    const res = await service.startSetup(FRONT);
    expect(res.setupUntil).toBe('2026-11-26T02:20:00.000Z');
    expect(commands.poll(board)).toEqual({
      setup: true,
      commands: [{ id: res.commandId, type: 'presets' }],
    });
    await expect(service.presets(FRONT)).resolves.toEqual({ presets: null, reportedAt: null });
  });
});
