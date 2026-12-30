import { Logger } from '@nestjs/common';
import type { AppConfig } from '../config/config.js';
import type { FrameJob, FrameQueue } from '../attendance/frame-queue.js';
import type {
  CameraIdentity,
  CameraRepo,
  CameraZones,
  LiveSession,
  SessionRulesRow,
} from './camera.repo.js';
import { CameraService, MAX_WAITING_FRAMES } from './camera.service.js';
import { verifyMediaToken } from '../media/media-token.js';
import type { DoorProcessor, TripResult } from '../door/door.processor.js';
import { DoorEntries } from '../door/door-entries.js';
import { FaceResults } from '../attendance/face-results.js';
import type { ZoneVisitSource } from '../attendance/zone-visits.js';
import type { OpenTrips } from '../door/open-trips.js';

const NOW = new Date('2026-10-22T02:00:00Z'); // 09:00 เวลาไทย

const front: CameraIdentity = { id: 'cam1', roomId: 'r1', kind: 'front' };
const door: CameraIdentity = { id: 'cam2', roomId: 'r1', kind: 'door' };
const overview: CameraIdentity = { id: 'cam3', roomId: 'r1', kind: 'overview' };

const session: LiveSession = {
  id: 's1',
  courseCode: 'CS101',
  courseName: 'พื้นฐานโปรแกรม',
  startsAt: new Date('2026-10-22T02:00:00Z'),
  endsAt: new Date('2026-10-22T05:00:00Z'),
};

const jpeg = (size = 100) => {
  const buffer = Buffer.alloc(size, 1);
  buffer.set([0xff, 0xd8, 0xff]);
  return { buffer, mimetype: 'image/jpeg', size };
};

function setup(
  opts: {
    live?: LiveSession | null;
    waiting?: number;
    openBefore?: number;
    media?: boolean;
    overview?: boolean;
    visit?: string[];
    openTrips?: string[];
    openTripsFail?: boolean;
    zones?: CameraZones;
    zonesFail?: boolean;
    rules?: SessionRulesRow | null;
    handleOut?: () => Promise<void>;
  } = {},
) {
  const calls: { roomId: string; opensBy: Date; now: Date }[] = [];
  const zoneCalls: string[] = [];
  const ruleCalls: string[] = [];
  const added: FrameJob[] = [];
  const repo: CameraRepo = {
    findByTokenHash: async () => null,
    findById: async () => null,
    touch: async () => undefined,
    roomHasOverview: async () => opts.overview ?? false,
    liveSession: async (roomId, opensBy, now) => {
      calls.push({ roomId, opensBy, now });
      return opts.live === undefined ? session : opts.live;
    },
    zones: async (cameraId) => {
      zoneCalls.push(cameraId);
      if (opts.zonesFail) throw new Error('db down');
      return opts.zones ?? { restPreset: null, zones: [] };
    },
    sessionRules: async (sessionId) => {
      ruleCalls.push(sessionId);
      return opts.rules === undefined ? null : opts.rules;
    },
  };
  const queue: FrameQueue = {
    add: async (job) => {
      added.push(job);
    },
    waiting: async () => opts.waiting ?? 0,
  };
  const outs: { sessionId: string; images: Buffer[]; outAt: Date }[] = [];
  const doorProcessor = {
    handleOut: async (sessionId: string, images: Buffer[], outAt: Date): Promise<TripResult> => {
      outs.push({ sessionId, images, outAt });
      await opts.handleOut?.();
      return 'confirmed';
    },
  } as unknown as DoorProcessor;
  const entries = new DoorEntries(() => NOW);
  const config = {
    cameraOpenBeforeMin: opts.openBefore ?? 0,
    boardFaceModel: 'buffalo_l',
    mediaServerSecret: opts.media ? 's'.repeat(32) : null,
    mediaTokenSecret: opts.media ? 't'.repeat(32) : null,
    mediaRtspUrl: 'rtsp://media.test:8554',
  } as AppConfig;
  const faceResults = new FaceResults(() => NOW);
  const visitsAsked: { sessionId: string; now: Date }[] = [];
  const requests: { sessionId: string; entryAt: Date; userIds: string[] }[] = [];
  const zoneVisits: ZoneVisitSource = {
    due: async (sessionId, now) => {
      visitsAsked.push({ sessionId, now });
      return opts.visit ?? [];
    },
    requestFromEntry: (sessionId, entryAt, userIds) =>
      void requests.push({ sessionId, entryAt, userIds }),
  };
  const openTrips = {
    list: async () => {
      if (opts.openTripsFail) throw new Error('db down');
      return opts.openTrips ?? [];
    },
  } as unknown as OpenTrips;
  const service = new CameraService(
    repo,
    queue,
    config,
    () => NOW,
    doorProcessor,
    entries,
    faceResults,
    zoneVisits,
    openTrips,
  );
  return {
    service,
    calls,
    added,
    outs,
    entries,
    faceResults,
    visitsAsked,
    requests,
    zoneCalls,
    ruleCalls,
  };
}

describe('CameraService.currentSession', () => {
  it('ไม่มีคาบได้ null', async () => {
    const { service } = setup({ live: null });
    await expect(service.currentSession(front)).resolves.toEqual({
      session: null,
      fps: 1,
      checkin: true,
      stream: null,
      zones: [],
      restPreset: null,
      checkinUntil: null,
      doorUntil: null,
    });
  });

  it('มีคาบได้ข้อมูลคาบเป็นเวลา ISO', async () => {
    const { service } = setup();
    await expect(service.currentSession(front)).resolves.toEqual({
      session: {
        id: 's1',
        courseCode: 'CS101',
        courseName: 'พื้นฐานโปรแกรม',
        startsAt: '2026-10-22T02:00:00.000Z',
        endsAt: '2026-10-22T05:00:00.000Z',
      },
      fps: 1,
      checkin: true,
      stream: null,
      zones: [],
      restPreset: null,
      checkinUntil: null,
      doorUntil: null,
    });
  });

  it('ตั้ง media server แล้ว มีคาบ = บอกที่ส่งวิดีโอ 15 fps 1500 kbps พร้อม token ส่งวิดีโออายุ 10 นาที', async () => {
    const { service } = setup({ media: true });
    const { stream } = await service.currentSession(front);
    expect(stream).toMatchObject({ fps: 15, bitrateKbps: 1500 });
    const url = new URL(stream!.url);
    expect(`${url.protocol}//${url.host}${url.pathname}`).toBe('rtsp://media.test:8554/cam/cam1');
    expect(verifyMediaToken('t'.repeat(32), url.searchParams.get('token')!, NOW)).toEqual({
      sub: 'cam1',
      path: 'cam/cam1',
      act: 'publish',
      sid: 's1',
      exp: NOW.getTime() + 10 * 60_000,
    });
  });

  it('ไม่มีคาบ ไม่ส่งวิดีโอ', async () => {
    await expect(
      setup({ media: true, live: null }).service.currentSession(front),
    ).resolves.toMatchObject({ stream: null });
  });

  it('กล้องประตูส่งวิดีโอไป path ของตัวเอง', async () => {
    const { stream } = await setup({ media: true }).service.currentSession(door);
    expect(stream?.url).toContain(`/cam/${door.id}?token=`);
  });

  it('หาคาบของห้องกล้องนี้ โดยเลื่อนเวลาเปิดตาม CAMERA_OPEN_BEFORE_MIN', async () => {
    const { service, calls } = setup({ openBefore: 10 });
    await service.currentSession(front);
    expect(calls).toEqual([{ roomId: 'r1', opensBy: new Date('2026-10-22T02:10:00Z'), now: NOW }]);
  });
});

describe('CameraService.currentSession (กล้องภาพรวม)', () => {
  it('overview_gets_stream_and_no_checkin', async () => {
    const res = await setup({ media: true, overview: true }).service.currentSession(overview);
    expect(res.checkin).toBe(false);
    expect(res.stream?.url).toContain('/cam/cam3?token=');
  });

  it('front_has_no_stream_when_room_has_overview (ยังเช็คชื่อ)', async () => {
    const res = await setup({ media: true, overview: true }).service.currentSession(front);
    expect(res).toMatchObject({ checkin: true, stream: null });
    expect(res.session?.id).toBe('s1');
  });

  it('front_keeps_stream_without_overview', async () => {
    const res = await setup({ media: true }).service.currentSession(front);
    expect(res.stream?.url).toContain('/cam/cam1?token=');
  });

  it('กล้องภาพรวมส่งเฟรมไม่ได้ 403', async () => {
    await expect(setup().service.acceptFrame(overview, jpeg())).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe('CameraService.acceptFrame', () => {
  it('ปกติเข้าคิวพร้อมเวลาที่รับภาพจากเซิร์ฟเวอร์', async () => {
    const { service, added } = setup();
    const file = jpeg();
    await expect(service.acceptFrame(front, file)).resolves.toEqual({ queued: true });
    expect(added).toEqual([
      {
        sessionId: 's1',
        cameraId: 'cam1',
        receivedAt: NOW.toISOString(),
        image: file.buffer.toString('base64'),
      },
    ]);
  });

  it('กล้องประตูได้ 403 NOT_FRONT_CAMERA', async () => {
    const { service, added } = setup();
    await expect(service.acceptFrame(door, jpeg())).rejects.toMatchObject({
      status: 403,
      code: 'NOT_FRONT_CAMERA',
    });
    expect(added).toEqual([]);
  });

  it('ไม่แนบรูป หรือไม่ใช่ JPEG ได้ 400', async () => {
    const { service } = setup();
    await expect(service.acceptFrame(front, undefined)).rejects.toMatchObject({
      status: 400,
      code: 'IMAGE_REQUIRED',
    });
    await expect(
      service.acceptFrame(front, { buffer: Buffer.from('hello'), mimetype: 'image/jpeg', size: 5 }),
    ).rejects.toMatchObject({ status: 400, code: 'UNSUPPORTED_IMAGE' });
  });

  it('ไม่มีคาบได้ 409 NO_LIVE_SESSION', async () => {
    const { service, added } = setup({ live: null });
    await expect(service.acceptFrame(front, jpeg())).rejects.toMatchObject({
      status: 409,
      code: 'NO_LIVE_SESSION',
    });
    expect(added).toEqual([]);
  });

  it('คิวค้างเกินได้ 429 BUSY', async () => {
    const { service, added } = setup({ waiting: MAX_WAITING_FRAMES + 1 });
    await expect(service.acceptFrame(front, jpeg())).rejects.toMatchObject({
      status: 429,
      code: 'BUSY',
    });
    expect(added).toEqual([]);
  });
});

describe('CameraService.acceptDoorCrossing', () => {
  it('ออก: ส่งรูปให้ DoorProcessor พร้อมเวลาที่รับจากเซิร์ฟเวอร์ และคืนผลรอบ', async () => {
    const { service, outs } = setup();
    const file = jpeg();
    await expect(service.acceptDoorCrossing(door, 'out', [file])).resolves.toEqual({
      trip: 'confirmed',
    });
    expect(outs).toEqual([{ sessionId: 's1', images: [file.buffer], outAt: NOW }]);
  });

  it('ใช้เวลาข้ามเส้น at จากบอร์ด (ส่งช้าเพราะเน็ตหลุด) ทั้งหาคาบและเป็นเวลาออก', async () => {
    const { service, outs, calls } = setup();
    const at = new Date(NOW.getTime() - 9 * 60_000);
    await service.acceptDoorCrossing(door, 'out', [], at.toISOString());
    expect(outs[0].outAt).toEqual(at);
    expect(calls[0].now).toEqual(at);
  });

  const CROSSING = '0b6f3c1e-9a43-4d4e-8f0a-2c5d7e9b1a34';

  it('บอร์ดส่งซ้ำด้วย crossingId เดิม จดครั้งเดียวและได้ผลเดิม แม้ครั้งแรกยังทำไม่เสร็จ', async () => {
    let finish = () => {};
    const { service, outs } = setup({
      handleOut: () => new Promise<void>((resolve) => (finish = resolve)),
    });
    const send = () => service.acceptDoorCrossing(door, 'out', [], undefined, CROSSING);
    const both = [send(), send()];
    await vi.waitFor(() => expect(outs).toHaveLength(1));
    finish();
    await expect(Promise.all(both)).resolves.toEqual([{ trip: 'confirmed' }, { trip: 'confirmed' }]);
    await send();
    expect(outs).toHaveLength(1);
  });

  it('บอร์ดไม่ส่ง crossingId หรือส่งผิดรูปแบบ จดทุกครั้ง ไม่เอาไปรวมกับของคนอื่น', async () => {
    const { service, outs } = setup();
    for (const id of [undefined, 'x', 'x', 5, 5]) await service.acceptDoorCrossing(door, 'out', [], undefined, id);
    expect(outs).toHaveLength(5);
  });

  it('ขาเข้าที่ส่งซ้ำนับคนเดียว ส่วนคนละคนที่ข้ามพร้อมกันนับแยก', async () => {
    const { service, entries } = setup();
    const at = new Date(NOW.getTime() - 60_000);
    const send = (id: string) => service.acceptDoorCrossing(door, 'in', [], at.toISOString(), id);
    await send(CROSSING);
    await send(CROSSING);
    expect(entries.between('s1', at, NOW)).toHaveLength(1);
    await send(CROSSING.replace('0b', '1b'));
    expect(entries.between('s1', at, NOW)).toHaveLength(2);
  });

  it('ครั้งแรกบันทึกไม่สำเร็จ ส่งซ้ำแล้วจดใหม่ได้', async () => {
    let down = true;
    const { service, outs } = setup({
      handleOut: async () => {
        if (down) throw new Error('db down');
      },
    });
    const send = () => service.acceptDoorCrossing(door, 'out', [], undefined, CROSSING);
    await expect(send()).rejects.toThrow('db down');
    down = false;
    await expect(send()).resolves.toEqual({ trip: 'confirmed' });
    expect(outs).toHaveLength(2);
  });

  it('เข้า: at ใช้จดเวลาเข้า', async () => {
    const { service, entries } = setup();
    const at = new Date(NOW.getTime() - 60_000);
    await service.acceptDoorCrossing(door, 'in', [], at.toISOString());
    expect(entries.between('s1', at, NOW)).toEqual([at]);
  });

  it.each([
    ['เก่าเกิน 10 นาที', new Date(NOW.getTime() - 10 * 60_000 - 1).toISOString()],
    ['อนาคตเกิน 30 วิ', new Date(NOW.getTime() + 31_000).toISOString()],
    ['อ่านไม่ได้', 'yesterday'],
    ['ไม่ใช่ข้อความ', 12345],
  ])('at %s ใช้เวลาที่รับแทน', async (_name, at) => {
    const { service, outs } = setup();
    await service.acceptDoorCrossing(door, 'out', [], at);
    expect(outs[0].outAt).toEqual(NOW);
  });

  it('at ในอนาคตไม่เกิน 30 วิ (นาฬิกาบอร์ดเร็ว) ใช้เวลาที่รับ', async () => {
    const { service, outs } = setup();
    await service.acceptDoorCrossing(
      door,
      'out',
      [],
      new Date(NOW.getTime() + 5_000).toISOString(),
    );
    expect(outs[0].outAt).toEqual(NOW);
  });

  it('ออกโดยไม่มีรูปก็รับ', async () => {
    const { service, outs } = setup();
    await service.acceptDoorCrossing(door, 'out', []);
    expect(outs[0].images).toEqual([]);
  });

  it('entry_with_open_trips_requests_visit_of_their_zones', async () => {
    const { service, requests, entries } = setup({ openTrips: ['a', 'b'] });
    await expect(service.acceptDoorCrossing(door, 'in', [])).resolves.toEqual({ trip: null });
    expect(requests).toEqual([{ sessionId: 's1', entryAt: NOW, userIds: ['a', 'b'] }]);
    expect(entries.between('s1', NOW, NOW)).toEqual([NOW]);
  });

  it('entry_without_open_trips_requests_nothing', async () => {
    const { service, requests, entries } = setup({ openTrips: [] });
    await service.acceptDoorCrossing(door, 'in', []);
    expect(requests).toEqual([]);
    expect(entries.between('s1', NOW, NOW)).toEqual([NOW]);
  });

  it('ออก: ไม่ขอเยี่ยมโซน', async () => {
    const { service, requests } = setup({ openTrips: ['a'] });
    await service.acceptDoorCrossing(door, 'out', []);
    expect(requests).toEqual([]);
  });

  it('เข้า: อ่านรอบนอกห้องไม่ได้ ยังจดเวลาเข้าและตอบปกติ', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service, requests, entries } = setup({ openTripsFail: true });
    await expect(service.acceptDoorCrossing(door, 'in', [])).resolves.toEqual({ trip: null });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    expect(requests).toEqual([]);
    expect(entries.between('s1', NOW, NOW)).toEqual([NOW]);
  });

  it('เข้า: จดเวลาเข้าถึงหมดคาบ คืน trip null และไม่สนรูปที่แนบมา', async () => {
    const { service, outs, entries } = setup();
    await expect(
      service.acceptDoorCrossing(door, 'in', [
        { buffer: Buffer.from('x'), mimetype: 'image/jpeg', size: 1 },
      ]),
    ).resolves.toEqual({ trip: null });
    expect(outs).toEqual([]);
    expect(entries.between('s1', new Date(NOW.getTime() - 1000), NOW)).toEqual([NOW]);
  });

  it('กล้องหน้าห้องได้ 403 NOT_DOOR_CAMERA', async () => {
    const { service, outs } = setup();
    await expect(service.acceptDoorCrossing(front, 'out', [])).rejects.toMatchObject({
      status: 403,
      code: 'NOT_DOOR_CAMERA',
    });
    expect(outs).toEqual([]);
  });

  it('ไม่มีคาบได้ 409 NO_LIVE_SESSION (ทั้งออกและเข้า)', async () => {
    const { service, outs } = setup({ live: null });
    await expect(service.acceptDoorCrossing(door, 'out', [jpeg()])).rejects.toMatchObject({
      status: 409,
      code: 'NO_LIVE_SESSION',
    });
    await expect(service.acceptDoorCrossing(door, 'in', [])).rejects.toMatchObject({ status: 409 });
    expect(outs).toEqual([]);
  });

  it('ถามคาบด้วยวิธีเดียวกับกล้องหน้าห้อง (liveSession ของห้อง ณ เวลารับ)', async () => {
    const { service, calls } = setup({ openBefore: 10 });
    await service.acceptDoorCrossing(door, 'out', []);
    expect(calls).toEqual([{ roomId: 'r1', opensBy: new Date('2026-10-22T02:10:00Z'), now: NOW }]);
  });

  it('รูปไม่ใช่ JPEG ได้ 400 UNSUPPORTED_IMAGE', async () => {
    const { service, outs } = setup();
    await expect(
      service.acceptDoorCrossing(door, 'out', [
        jpeg(),
        { buffer: Buffer.from('hello'), mimetype: 'image/jpeg', size: 5 },
      ]),
    ).rejects.toMatchObject({ status: 400, code: 'UNSUPPORTED_IMAGE' });
    expect(outs).toEqual([]);
  });

  it('direction ไม่ใช่ out หรือ in ได้ 400', async () => {
    const { service } = setup();
    await expect(service.acceptDoorCrossing(door, undefined, [])).rejects.toMatchObject({
      status: 400,
      code: 'BAD_DIRECTION',
    });
    await expect(service.acceptDoorCrossing(door, 'sideways', [])).rejects.toMatchObject({
      status: 400,
      code: 'BAD_DIRECTION',
    });
  });
});

describe('CameraService.currentSession (โซนของบอร์ดหมุน)', () => {
  const zones: CameraZones = {
    restPreset: '9',
    zones: [
      {
        name: 'ซ้าย',
        widePreset: '1',
        zooms: [{ name: 'หลังซ้าย', preset: '2', rect: { x1: 0, y1: 0, x2: 0.5, y2: 0.5 } }],
      },
      { name: 'ขวา', widePreset: '3', zooms: [] },
    ],
  };
  const classRules = (absentAfterMin: number | null): SessionRulesRow => ({
    session: { kind: 'class', lateAfterMin: null, absentAfterMin: null, outOfRoomLimitMin: null },
    course: { lateAfterMin: 15, absentAfterMin, outOfRoomLimitMin: 15 },
  });

  it('front_session_returns_zones_rest_and_checkin_until (startsAt + absentAfterMin)', async () => {
    const { service, zoneCalls, ruleCalls } = setup({ zones, rules: classRules(30) });
    const res = await service.currentSession(front);
    expect(res).toMatchObject({
      zones: zones.zones,
      restPreset: '9',
      checkinUntil: '2026-10-22T02:30:00.000Z',
    });
    expect(zoneCalls).toEqual(['cam1']);
    expect(ruleCalls).toEqual(['s1']);
  });

  it('front_session_returns_door_until (startsAt + lateAfterMin)', async () => {
    const res = await setup({ zones, rules: classRules(30) }).service.currentSession(front);
    expect(res.doorUntil).toBe('2026-10-22T02:15:00.000Z');
  });

  it('absentAfterMin เป็น null = หมุนทั้งคาบ (checkinUntil null)', async () => {
    const res = await setup({ zones, rules: classRules(null) }).service.currentSession(front);
    expect(res).toMatchObject({ zones: zones.zones, restPreset: '9', checkinUntil: null });
  });

  it('คาบสอบใช้เกณฑ์ขาดของคาบผ่าน rulesFor (ไม่ใช้ของวิชา)', async () => {
    const rules: SessionRulesRow = {
      session: { kind: 'exam', lateAfterMin: 5, absentAfterMin: 45, outOfRoomLimitMin: null },
      course: { lateAfterMin: 15, absentAfterMin: 30, outOfRoomLimitMin: 15 },
    };
    const res = await setup({ zones, rules }).service.currentSession(front);
    expect(res.checkinUntil).toBe('2026-10-22T02:45:00.000Z');
    expect(res.doorUntil).toBe('2026-10-22T02:05:00.000Z');
    const noAbsent = await setup({
      zones,
      rules: { ...rules, session: { ...rules.session, absentAfterMin: null } },
    }).service.currentSession(front);
    expect(noAbsent.checkinUntil).toBeNull();
  });

  it('วิชาไม่มีแถวเกณฑ์ ใช้เกณฑ์ตั้งต้น (ขาดตอนหมดคาบ)', async () => {
    const res = await setup({
      zones,
      rules: { session: classRules(30).session, course: null },
    }).service.currentSession(front);
    expect(res.checkinUntil).toBeNull();
    expect(res.doorUntil).toBe('2026-10-22T02:15:00.000Z');
  });

  it('ยังไม่ตั้งโซน ได้ zones ว่าง restPreset null ไม่อ่านเกณฑ์', async () => {
    const { service, ruleCalls } = setup({ zones: { restPreset: '9', zones: [] } });
    await expect(service.currentSession(front)).resolves.toMatchObject({
      zones: [],
      restPreset: null,
      checkinUntil: null,
      doorUntil: null,
    });
    expect(ruleCalls).toEqual([]);
  });

  it('กล้องประตู/ภาพรวม และตอนไม่มีคาบ ไม่อ่านโซน', async () => {
    const { service, zoneCalls } = setup({ zones, rules: classRules(30), media: true });
    for (const camera of [door, overview]) {
      await expect(service.currentSession(camera)).resolves.toMatchObject({
        zones: [],
        restPreset: null,
        checkinUntil: null,
        doorUntil: null,
      });
    }
    const idle = setup({ zones, live: null });
    await expect(idle.service.currentSession(front)).resolves.toMatchObject({ zones: [] });
    expect([...zoneCalls, ...idle.zoneCalls]).toEqual([]);
  });

  it('อ่านโซนไม่ได้ (เช่นยังไม่ได้ db push) เว็บแคมยังได้คาบตามเดิม', async () => {
    const res = await setup({ zonesFail: true }).service.currentSession(front);
    expect(res).toMatchObject({ session: { id: 's1' }, checkin: true, zones: [] });
  });
});

describe('CameraService.currentSession (กล้องประตู)', () => {
  it('กล้องประตูได้คาบพร้อมที่ส่งวิดีโอ', async () => {
    const { service } = setup({ media: true });
    await expect(service.currentSession(door)).resolves.toMatchObject({
      session: { id: 's1' },
      stream: { fps: 15, bitrateKbps: 1500 },
    });
  });
});

describe('CameraService.acceptFaces', () => {
  const embedding = Array.from({ length: 512 }, (_, i) => (i === 0 ? 1 : 0));
  const body = (over: Record<string, unknown> = {}) => ({
    capturedAt: '2020-01-01T00:00:00Z',
    model: 'buffalo_l',
    width: 640,
    height: 480,
    skippedSmall: 0,
    faces: [{ bbox: [10, 10, 100, 100], detScore: 0.9, embedding, liveness: 0.8, crop: null }],
    ...over,
  });

  it('กล้องประตูได้ 403', async () => {
    const { service } = setup();
    await expect(service.acceptFaces(door, body())).rejects.toMatchObject({
      status: 403,
      code: 'NOT_FRONT_CAMERA',
    });
  });

  it('body ผิดได้ 400 INVALID_FACES และไม่เข้าคิว', async () => {
    const { service, added } = setup();
    await expect(service.acceptFaces(front, body({ model: 'x' }))).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_FACES',
    });
    expect(added).toEqual([]);
  });

  it('ไม่มีคาบได้ 409', async () => {
    const { service } = setup({ live: null });
    await expect(service.acceptFaces(front, body())).rejects.toMatchObject({
      status: 409,
      code: 'NO_LIVE_SESSION',
    });
  });

  it('คิวรอเกินได้ 429', async () => {
    const { service, added } = setup({ waiting: MAX_WAITING_FRAMES + 1 });
    await expect(service.acceptFaces(front, body())).rejects.toMatchObject({
      status: 429,
      code: 'BUSY',
    });
    expect(added).toEqual([]);
  });

  it('คิวรอเท่าเพดานพอดียังรับ', async () => {
    const { service, added } = setup({ waiting: MAX_WAITING_FRAMES });
    await service.acceptFaces(front, body());
    expect(added).toHaveLength(1);
  });

  it('มี capturedAt แล้ว receivedAt ยังเป็นนาฬิกา API', async () => {
    const { service, added } = setup();
    await service.acceptFaces(front, body({ capturedAt: '2031-01-01T00:00:00Z' }));
    expect(added[0].receivedAt).toBe(NOW.toISOString());
  });

  it('ปกติเข้าคิวพร้อม result และ receivedAt เป็นนาฬิกา API ไม่ใช่ capturedAt', async () => {
    const { service, added } = setup();
    await expect(service.acceptFaces(front, body())).resolves.toEqual({ queued: true });
    expect(added).toHaveLength(1);
    const job = added[0];
    expect(job.receivedAt).toBe(NOW.toISOString());
    expect(job.sessionId).toBe('s1');
    expect(job.cameraId).toBe('cam1');
    expect('result' in job && job.result.faces).toHaveLength(1);
    expect('image' in job).toBe(false);
  });
});

const FRAME_ID = '0b6f3c1e-9a43-4d4e-8f0a-2c5d7e9b1a34';

describe('CameraService ผลรายหน้า (บอร์ดหมุนโซน)', () => {
  const embedding = Array.from({ length: 512 }, (_, i) => (i === 0 ? 1 : 0));
  const faceIn = (over: Record<string, unknown> = {}) => ({
    bbox: [10, 10, 100, 100],
    detScore: 0.9,
    embedding,
    liveness: 0.8,
    crop: null,
    ...over,
  });
  const body = (over: Record<string, unknown> = {}) => ({
    model: 'buffalo_l',
    width: 640,
    height: 480,
    faces: [faceIn()],
    ...over,
  });

  it('มี frameId: เข้าคิวพร้อม frameId/preset/ป้าย และตอบ visit ของคาบ', async () => {
    const { service, added, visitsAsked } = setup({ visit: ['p2'] });
    await expect(
      service.acceptFaces(
        front,
        body({ frameId: FRAME_ID, preset: 'p1', faces: [faceIn({ decideOnly: true })] }),
      ),
    ).resolves.toEqual({ queued: true, visit: ['p2'] });
    expect(visitsAsked).toEqual([{ sessionId: 's1', now: NOW }]);
    expect(added[0]).toMatchObject({
      frameId: FRAME_ID,
      preset: 'p1',
      flags: [{ decideOnly: true, smallFace: false }],
    });
  });

  describe('เฟรมตอนกล้องมองประตู (preset พัก)', () => {
    const zone = (widePreset: string) => ({ name: widePreset, widePreset, zooms: [] });
    const atDoor = async (preset: string, opts: Parameters<typeof setup>[0]) => {
      const t = setup(opts);
      await t.service.acceptFaces(front, body({ frameId: FRAME_ID, preset }));
      await t.service.acceptFaces(front, body({ frameId: FRAME_ID, preset }));
      return { t, marks: t.added.map((j) => 'atDoor' in j && j.atDoor) };
    };

    it('ติด atDoor เฉพาะ preset พัก และอ่านโซนครั้งเดียว', async () => {
      const zones = { restPreset: '26', zones: [zone('27'), zone('26')] };
      const door = await atDoor('26', { zones });
      expect(door.marks).toEqual([true, true]);
      expect(door.t.zoneCalls).toEqual(['cam1']);
      expect((await atDoor('27', { zones })).marks).toEqual([false, false]);
    });

    it('ไม่ได้ตั้ง preset พัก ใช้โซนแรกเหมือนบอร์ด', async () => {
      const zones = { restPreset: null, zones: [zone('5'), zone('6')] };
      expect((await atDoor('5', { zones })).marks).toEqual([true, true]);
    });

    it('อ่านโซนไม่ได้ ยังรับเฟรม', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      expect((await atDoor('26', { zonesFail: true })).marks).toEqual([false, false]);
      warn.mockRestore();
    });
  });

  it('ไม่มี frameId (บอร์ดรุ่นเดิม) งานและคำตอบเหมือนเดิม', async () => {
    const { service, added } = setup({ visit: ['p2'] });
    await expect(service.acceptFaces(front, body())).resolves.toEqual({ queued: true });
    expect(Object.keys(added[0]).sort()).toEqual(['cameraId', 'receivedAt', 'result', 'sessionId']);
  });

  it('frameResults: ได้ผลของเฟรมกล้องนี้ และ visit', async () => {
    const { service, faceResults } = setup({ visit: ['p9'] });
    expect(await service.frameResults(front, FRAME_ID)).toEqual({ results: null, visit: ['p9'] });
    faceResults.put('cam1', FRAME_ID, [{ kind: 'match', settled: true, liveness: 'live' }]);
    expect(await service.frameResults(front, FRAME_ID)).toEqual({
      results: [{ kind: 'match', settled: true, liveness: 'live' }],
      visit: ['p9'],
    });
  });

  it('frameResults: frameId ของกล้องอื่นได้ null', async () => {
    const { service, faceResults } = setup();
    faceResults.put('other-cam', FRAME_ID, [{ kind: 'match', settled: true, liveness: 'live' }]);
    expect(await service.frameResults(front, FRAME_ID)).toEqual({ results: null, visit: [] });
  });

  it('frameResults: ไม่มีคาบ visit ว่าง แต่ยังได้ผล', async () => {
    const { service, faceResults, visitsAsked } = setup({ live: null, visit: ['p9'] });
    faceResults.put('cam1', FRAME_ID, []);
    expect(await service.frameResults(front, FRAME_ID)).toEqual({ results: [], visit: [] });
    expect(visitsAsked).toEqual([]);
  });

  it('frameResults: กล้องที่ไม่ใช่ front ได้ 403 · frameId ไม่ใช่ uuid ได้ 400', async () => {
    const { service } = setup();
    for (const cam of [door, overview]) {
      await expect(service.frameResults(cam, FRAME_ID)).rejects.toMatchObject({
        status: 403,
        code: 'NOT_FRONT_CAMERA',
      });
    }
    await expect(service.frameResults(front, 'abc')).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_FRAME_ID',
    });
  });
});
