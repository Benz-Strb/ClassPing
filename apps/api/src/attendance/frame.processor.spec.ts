import { Logger } from '@nestjs/common';
import type { AppConfig } from '../config/config.js';
import type { DetectedFace, DetectResult } from '../face/face.client.js';
import type {
  AttendanceRepo,
  AttendanceRow,
  CameraRecord,
  FaceEmbedding,
  SessionContext,
} from './attendance.repo.js';
import { DoorEntries } from '../door/door-entries.js';
import type { DoorRepo } from '../door/door.repo.js';
import { OpenTrips } from '../door/open-trips.js';
import { FaceResults, type FaceResult } from './face-results.js';
import type { FrameJob } from './frame-queue.js';
import { FrameProcessor, type FrameDeps } from './frame.processor.js';
import { LiveFaces } from './live-faces.js';
import { LiveStreaks } from './live-streaks.js';
import { RejectedGuesses } from './rejected-guesses.js';
import { StudentZones } from './student-zones.js';
import { ZoneVisits } from './zone-visits.js';

const POSES = ['front', 'left', 'right', 'up', 'down'];
const START = new Date('2026-10-23T02:00:00Z'); // 09:00

// เวกเตอร์ 3 มิติพอสำหรับทดสอบ: แกน x = นักศึกษา A, แกน y = นักศึกษา B
const A = [1, 0, 0];
const B = [0, 1, 0];
const between = [0.42, 0, 0.9075]; // cos กับ A ~0.42 = คะแนนกลาง
const stranger = [0, 0, 1];

const context: SessionContext = {
  courseId: 'c1',
  startsAt: START,
  endsAt: new Date('2026-10-23T05:00:00Z'),
  rules: { lateAfterMin: 15, absentAfterMin: null, outOfRoomLimitMin: 15 },
};

const face = (
  embedding: number[],
  crop: string | null = 'Y3JvcA==',
  bbox: [number, number, number, number] = [0, 0, 100, 100],
): DetectedFace => ({
  bbox,
  detScore: 0.9,
  embedding,
  pose: null,
  crop,
});

const job = (minute: number): FrameJob => ({
  sessionId: 's1',
  cameraId: 'cam1',
  receivedAt: new Date(START.getTime() + minute * 60_000).toISOString(),
  image: Buffer.from('frame').toString('base64'),
});

const resultJob = (minute: number, faces: DetectedFace[]): FrameJob => {
  const result: DetectResult = { width: 640, height: 480, faces, skippedSmall: 0 };
  return {
    sessionId: 's1',
    cameraId: 'cam1',
    receivedAt: new Date(START.getTime() + minute * 60_000).toISOString(),
    result,
  };
};

const FRAME_ID = '0b6f3c1e-9a43-4d4e-8f0a-2c5d7e9b1a34';

// งานจากบอร์ดรุ่นหมุนโซน มี frameId/preset/ป้ายต่อหน้า
const boardJob = (
  minute: number,
  faces: DetectedFace[],
  extra: {
    frameId?: string;
    preset?: string;
    atDoor?: true;
    flags?: { decideOnly: boolean; smallFace: boolean }[];
  } = {},
): FrameJob => {
  const base = resultJob(minute, faces);
  return {
    ...base,
    frameId: FRAME_ID,
    flags: faces.map(() => ({ decideOnly: false, smallFace: false })),
    ...extra,
  } as FrameJob;
};

function setup(
  opts: {
    context?: SessionContext | null;
    complete?: string[];
    liveness?: boolean;
    matchLog?: boolean;
    openTrips?: string[];
    outAt?: Date;
    faceServiceDown?: boolean;
    verify?: (crop: Buffer) => Promise<number[] | null>;
  } = {},
) {
  const rows = new Map<string, AttendanceRow & { record: CameraRecord }>();
  const uploads: string[] = [];
  const removed: string[] = [];
  const unknowns: string[] = [];
  let failUnknown = false;
  let faces: DetectedFace[] = [];
  let failWrite = false;
  let failFind = false;
  const finds: string[][] = [];
  let failUpload = false;
  let beforeWrite = () => {};
  let detectCalls = 0;
  const verifyCalls: Buffer[] = [];
  let verifyAs: (crop: Buffer) => Promise<number[] | null> = opts.verify ?? (async () => A);
  const closes: { userId: string; backAt: Date; by: string }[] = [];
  let closeResult = true;
  let closeWhen: ((backAt: Date) => boolean) | null = null;
  let failClose: string | null = null;
  let failLoad = false;
  const modelsAsked: string[] = [];
  const contextsAsked: string[] = [];
  let later = 0;
  const tripLists = { n: 0 };

  const embeddings: FaceEmbedding[] = [];
  for (const [userId, vector] of [
    ['a', A],
    ['b', B],
  ] as const) {
    const poses = (opts.complete ?? ['a', 'b']).includes(userId) ? POSES : POSES.slice(0, 2);
    for (const pose of poses) embeddings.push({ userId, pose, embedding: vector });
  }

  const repo: AttendanceRepo = {
    sessionContext: async (id) => (contextsAsked.push(id), opts.context === undefined ? context : opts.context),
    faceEmbeddings: async (userIds, model) => {
      modelsAsked.push(model);
      return embeddings.filter((e) => userIds.includes(e.userId));
    },
    findMany: async (_s, userIds) => {
      finds.push(userIds);
      if (failFind) throw new Error('db down');
      return new Map(userIds.flatMap((id) => (rows.has(id) ? [[id, rows.get(id)!] as const] : [])));
    },
    insertIfAbsent: async (record) => {
      beforeWrite();
      if (failWrite) throw new Error('db down');
      if (rows.has(record.userId)) return false;
      rows.set(record.userId, {
        status: record.status,
        updatedBy: null,
        imagePath: record.imagePath,
        reviewReason: record.reviewReason,
        firstSeenAt: record.firstSeenAt,
        record,
      });
      return true;
    },
    replacePending: async (record) => {
      beforeWrite();
      if (failWrite) throw new Error('db down');
      const row = rows.get(record.userId);
      if (!row || row.status !== 'pending' || row.updatedBy !== null) return false;
      rows.set(record.userId, {
        status: record.status,
        updatedBy: null,
        imagePath: record.imagePath,
        reviewReason: record.reviewReason,
        firstSeenAt: record.firstSeenAt,
        record,
      });
      return true;
    },
    insertUnknown: async (_s, path) => {
      if (failUnknown) throw new Error('db down');
      unknowns.push(path);
    },
    unknownBefore: async () => [],
    deleteUnknown: async () => undefined,
    uploadCapture: async (path) => {
      if (failUpload) throw new Error('storage down');
      uploads.push(path);
    },
    removeCaptures: async (paths) => void removed.push(...paths),
  };
  const door: DoorRepo = {
    insertTrip: async () => true,
    unknownTripsBefore: async () => [],
    deleteTrips: async () => undefined,
    openTripUserIds: async () => {
      if (failLoad) throw new Error('db down');
      return opts.openTrips ?? [];
    },
    demotePendingTrip: async () => null,
    restorePendingTrip: async () => undefined,
    closeTrip: async (_s: string, userId: string, backAt: Date, by: 'front') => {
      if (failClose === userId) throw new Error('db down');
      closes.push({ userId, backAt, by });
      return closeWhen ? closeWhen(backAt) : closeResult;
    },
    listTrips: async () => {
      tripLists.n++;
      return (opts.openTrips ?? []).map((userId) => ({
        id: userId,
        userId,
        status: 'confirmed' as const,
        outAt: opts.outAt ?? START,
        backAt: null,
        backBy: null,
        confidence: null,
        imagePath: null,
      }));
    },
    setBack: async () => false,
    deleteTrip: async () => false,
    identify: async () => false,
    courseTrips: async () => [],
  };
  const clock = () => new Date(START.getTime() + 3_600_000);
  const openTrips = new OpenTrips(door, clock);
  const deps: FrameDeps = {
    detect: async () => {
      detectCalls++;
      return { width: 640, height: 480, faces, skippedSmall: 0 };
    },
    verifyCrop: async (crop) => {
      verifyCalls.push(crop);
      return verifyAs(crop);
    },
    model: async () => {
      if (opts.faceServiceDown) throw new Error('face service down');
      return 'buffalo_l';
    },
    enrolledUserIds: async () => ['a', 'b'],
  };
  const config = {
    matchAcceptMin: 0.5,
    matchReviewMin: 0.36,
    matchLog: opts.matchLog ?? false,
    livenessMin: opts.liveness ? 0.15 : null,
    livenessStreak: 3,
    boardFaceModel: 'board_model',
    boardVerifyMin: 0.9,
  } as AppConfig;
  const rejected = new RejectedGuesses(() => new Date(START.getTime() + 3_600_000));
  const liveFaces = new LiveFaces();
  const faceResults = new FaceResults(clock);
  const zones = new StudentZones(clock);
  const entries = new DoorEntries(clock);
  const visits = new ZoneVisits(zones, openTrips, entries, clock);
  const notices = { checkedIn: vi.fn(async () => {}) };
  const processor = new FrameProcessor(
    repo,
    deps,
    config,
    () => new Date(START.getTime() + 3_600_000 + later),
    rejected,
    liveFaces,
    new LiveStreaks(),
    openTrips,
    door,
    faceResults,
    zones,
    visits,
    notices,
  );

  return {
    processor,
    notices,
    faceResults,
    zones,
    entries,
    closes,
    tripLists,
    openTrips,
    closeReturns: (value: boolean) => (closeResult = value),
    closeWhen: (fn: (backAt: Date) => boolean) => (closeWhen = fn),
    closeFailsFor: (userId: string) => (failClose = userId),
    loadFails: () => (failLoad = true),
    rows,
    uploads,
    removed,
    unknowns,
    show: (list: DetectedFace[]) => (faces = list),
    breakWrites: () => (failWrite = true),
    breakUploads: (value: boolean) => (failUpload = value),
    breakUnknowns: (value: boolean) => (failUnknown = value),
    breakFind: () => (failFind = true),
    finds,
    teacherEdits: (userId: string) => {
      const row = rows.get(userId)!;
      rows.set(userId, { ...row, updatedBy: 'teacher1' });
    },
    detectCalls: () => detectCalls,
    verifyCalls,
    verifyAs: (fn: (crop: Buffer) => Promise<number[] | null>) => (verifyAs = fn),
    modelsAsked,
    contextsAsked,
    wait: (ms: number) => (later += ms),
    rejected,
    liveFaces,
    // จำลองอาจารย์กดแก้ระหว่างที่กล้องกำลังอัปโหลดรูป
    whileWriting: (fn: () => void) => (beforeWrite = fn),
  };
}

describe('FrameProcessor', () => {
  describe('งานที่มีผลจากบอร์ดแล้ว', () => {
    it('ไม่เรียก detect และบันทึกหน้ามั่นใจเหมือนงานภาพ', async () => {
      const t = setup();
      await expect(t.processor.process(resultJob(5, [face(A)]))).resolves.toEqual({
        matched: 1,
        review: 0,
        unknown: 0,
      });
      expect(t.detectCalls()).toBe(0);
      const row = t.rows.get('a')!;
      expect(row.status).toBe('present');
      expect(row.record.firstSeenAt).toEqual(new Date(resultJob(5, []).receivedAt));
      expect(t.uploads).toHaveLength(1);
    });

    it('คะแนนกลางเป็นรอตรวจ คนแปลกหน้าเป็นไม่รู้จัก เหมือนงานภาพ', async () => {
      const t = setup();
      await expect(
        t.processor.process(resultJob(5, [face(between), face(stranger)])),
      ).resolves.toEqual({ matched: 0, review: 1, unknown: 1 });
      expect(t.rows.get('a')!.status).toBe('pending');
      expect(t.unknowns).toHaveLength(1);
      expect(t.detectCalls()).toBe(0);

      const image = setup();
      image.show([face(between), face(stranger)]);
      await expect(image.processor.process(job(5))).resolves.toEqual({
        matched: 0,
        review: 1,
        unknown: 1,
      });
    });

    it('โหลด gallery ด้วย boardFaceModel แม้ face service ล่ม', async () => {
      const t = setup({ faceServiceDown: true });
      await t.processor.process(resultJob(5, [face(A)]));
      expect(t.modelsAsked).toEqual(['board_model']);
      expect(t.rows.get('a')!.status).toBe('present');
    });

    it('ไม่มีหน้าเลย ไม่ error', async () => {
      const t = setup();
      await expect(t.processor.process(resultJob(5, []))).resolves.toEqual({
        matched: 0,
        review: 0,
        unknown: 0,
      });
    });
  });

  describe('ตรวจหน้าจากบอร์ดซ้ำก่อนบันทึกว่ามา', () => {
    const warns = () => vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    it('verifies_before_marking_present', async () => {
      const t = setup();
      await t.processor.process(resultJob(5, [face(A)]));
      expect(t.verifyCalls).toEqual([Buffer.from('Y3JvcA==', 'base64')]);
      expect(t.rows.get('a')!.record).toMatchObject({ status: 'present', reviewReason: null });
      const late = setup({ verify: async () => B });
      await late.processor.process(resultJob(20, [face(B)]));
      expect(late.rows.get('b')!.status).toBe('late');
    });

    it('interpolated_embedding_attack_becomes_pending', async () => {
      // cos(A,crop)=0.2, cos(e,A)=0.6, cos(e,crop)~0.904
      const crop = [0.2, Math.sqrt(1 - 0.04), 0];
      const e = [0.6, 0.8, 0];
      const dot = (x: number[], y: number[]) => x.reduce((n, v, i) => n + v * y[i]!, 0);
      expect(dot(e, A)).toBeGreaterThan(0.5);
      expect(dot(e, crop)).toBeGreaterThanOrEqual(0.9);
      expect(dot(crop, A)).toBeLessThan(0.36);
      const t = setup({ complete: ['a'], verify: async () => crop });
      await t.processor.process(resultJob(5, [face(e)]));
      expect(t.rows.get('a')!.record).toMatchObject({ status: 'pending', reviewReason: null });
    });

    it('server_embedding_matching_other_student_becomes_pending', async () => {
      const t = setup({ verify: async () => B });
      await t.processor.process(resultJob(5, [face(A)]));
      expect(t.rows.get('a')!.record.status).toBe('pending');
      expect(t.rows.has('b')).toBe(false);
    });

    it('mismatch_becomes_pending', async () => {
      const warn = warns();
      const t = setup({ verify: async () => [0.5, 0.866, 0] });
      await t.processor.process(resultJob(5, [face(A)]));
      expect(t.rows.get('a')!.record).toMatchObject({ status: 'pending', reviewReason: null });
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it('no_face_in_crop_becomes_pending', async () => {
      const t = setup({ verify: async () => null });
      await t.processor.process(resultJob(5, [face(A)]));
      expect(t.rows.get('a')!.record).toMatchObject({ status: 'pending', reviewReason: null });
    });

    it('null_crop_becomes_pending', async () => {
      const t = setup();
      await t.processor.process(resultJob(5, [face(A, null)]));
      expect(t.verifyCalls).toHaveLength(0);
      expect(t.rows.get('a')!.record.status).toBe('pending');
    });

    it('face_service_error_becomes_pending_not_throw', async () => {
      const t = setup({
        verify: async () => {
          throw new Error('face down');
        },
      });
      await expect(t.processor.process(resultJob(5, [face(A)]))).resolves.toMatchObject({
        matched: 1,
      });
      expect(t.rows.get('a')!.record.status).toBe('pending');
    });

    it('no_verify_for_skip_or_pending', async () => {
      const t = setup();
      await t.processor.process(resultJob(5, [face(between)])); // review -> pending
      await t.processor.process(resultJob(6, [face(A, 'Y3JvcA==')])); // upgrade, verifies once
      expect(t.verifyCalls).toHaveLength(1);
      await t.processor.process(resultJob(7, [face(A)])); // already present -> skip
      expect(t.verifyCalls).toHaveLength(1);
    });

    it('image_jobs_never_verify', async () => {
      const t = setup();
      t.show([face(A)]);
      await t.processor.process(job(5));
      expect(t.verifyCalls).toHaveLength(0);
      expect(t.rows.get('a')!.status).toBe('present');
    });

    it('failed_verify_then_success_upgrades_pending', async () => {
      const t = setup();
      t.verifyAs(async () => null);
      await t.processor.process(resultJob(5, [face(A)]));
      expect(t.rows.get('a')!.status).toBe('pending');
      t.verifyAs(async () => A);
      await t.processor.process(resultJob(6, [face(A)]));
      expect(t.rows.get('a')!.record).toMatchObject({ status: 'present', reviewReason: null });
    });

    it('failed_verify_does_not_clear_spoof_row', async () => {
      const t = setup({ liveness: true });
      await t.processor.process(resultJob(0, [{ ...face(A), liveness: 0.05 }]));
      const before = t.rows.get('a');
      t.verifyAs(async () => null);
      for (const m of [1, 2, 3, 4]) {
        await t.processor.process(resultJob(m, [{ ...face(A), liveness: 0.9 }]));
      }
      expect(t.rows.get('a')).toBe(before);
      t.verifyAs(async () => A);
      await t.processor.process(resultJob(5, [{ ...face(A), liveness: 0.9 }]));
      expect(t.rows.get('a')!.record).toMatchObject({ status: 'present', reviewReason: null });
    });
  });

  describe('เว้นการตรวจครอปซ้ำหลังไม่ผ่าน', () => {
    const at = (seconds: number, faces: DetectedFace[]) => resultJob(5 + seconds / 60, faces);

    const down = async (): Promise<number[] | null> => {
      throw new Error('face down');
    };

    it('content_failure_skips_verify_within_5s', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const t = setup({ verify: async () => null });
      await t.processor.process(at(0, [face(A)]));
      await t.processor.process(at(4, [face(A)]));
      expect(t.verifyCalls).toHaveLength(1);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(t.rows.get('a')!.record.status).toBe('pending');
      warn.mockRestore();
    });

    it('backoff_keeps_pending_write_for_new_row', async () => {
      // แถวรอตรวจยังถูกเขียนตามปกติระหว่างช่วงเว้น
      const t = setup({ verify: down });
      await t.processor.process(at(0, [face(A)]));
      t.rows.delete('a');
      await t.processor.process(at(10, [face(A)]));
      expect(t.verifyCalls).toHaveLength(1);
      expect(t.rows.get('a')!.record).toMatchObject({ status: 'pending', reviewReason: null });
    });

    it.each([
      ['no face', async () => null],
      ['board mismatch', async () => [0.5, 0.866, 0]],
      ['other student', async () => B],
    ])('content_failure_retries_after_5s (%s)', async (_name, verify) => {
      const t = setup({ verify });
      await t.processor.process(at(0, [face(A)]));
      t.verifyAs(async () => A);
      await t.processor.process(at(4.9, [face(A)]));
      expect(t.verifyCalls).toHaveLength(1);
      await t.processor.process(at(5, [face(A)]));
      expect(t.verifyCalls).toHaveLength(2);
      expect(t.rows.get('a')!.status).toBe('present');
    });

    it('service_error_waits_30s', async () => {
      const t = setup({ verify: down });
      await t.processor.process(at(0, [face(A)]));
      t.verifyAs(async () => A);
      await t.processor.process(at(5, [face(A)]));
      await t.processor.process(at(29, [face(A)]));
      expect(t.verifyCalls).toHaveLength(1);
      await t.processor.process(at(30, [face(A)]));
      expect(t.verifyCalls).toHaveLength(2);
      expect(t.rows.get('a')!.status).toBe('present');
    });

    it('backoff_is_per_user', async () => {
      const t = setup({ verify: async (crop) => (crop.toString() === 'b' ? B : null) });
      await t.processor.process(at(0, [face(A, Buffer.from('a').toString('base64'))]));
      await t.processor.process(at(5, [face(B, Buffer.from('b').toString('base64'))]));
      expect(t.verifyCalls).toHaveLength(2);
      expect(t.rows.get('b')!.status).toBe('present');
    });

    it('pass_clears_backoff', async () => {
      const t = setup({ verify: async () => null });
      await t.processor.process(at(0, [face(A)]));
      const waits = t.processor['verifyWaits'];
      expect(waits.get('s1')!.until.has('a')).toBe(true);
      t.verifyAs(async () => A);
      await t.processor.process(at(6, [face(A)]));
      expect(waits.get('s1')!.until.has('a')).toBe(false);
      // ผ่านแล้วไม่มีช่วงเว้นค้าง ครั้งต่อไปที่ไม่ผ่านเริ่มนับใหม่
      t.verifyAs(down);
      await t.processor.process(at(7, [face(A)]));
      expect(t.verifyCalls).toHaveLength(2);
    });

    it('null_crop_does_not_start_backoff', async () => {
      const t = setup();
      await t.processor.process(at(0, [face(A, null)]));
      await t.processor.process(at(5, [face(A)]));
      expect(t.verifyCalls).toHaveLength(1);
      expect(t.rows.get('a')!.status).toBe('present');
    });
  });

  it('คาบหายไปแล้วไม่ทำอะไร', async () => {
    const t = setup({ context: null });
    t.show([face(A)]);
    await expect(t.processor.process(job(0))).resolves.toEqual({
      matched: 0,
      review: 0,
      unknown: 0,
    });
    expect(t.detectCalls()).toBe(0);
  });

  it('กล้องส่งภาพถี่ แต่ดึงข้อมูลคาบกับใบหน้าจากฐานนาทีละครั้ง และไม่จำของคาบเก่าไว้', async () => {
    const t = setup();
    t.show([face(A)]);
    const send = (sessionId: string) => t.processor.process({ ...job(5), sessionId } as FrameJob);
    for (const ms of [0, 1000, 58_999]) { t.wait(ms); await send('s1'); }
    expect([t.contextsAsked, t.modelsAsked]).toEqual([['s1'], ['buffalo_l']]);
    t.wait(1);
    await send('s1');
    expect([t.contextsAsked, t.modelsAsked.length]).toEqual([['s1', 's1'], 2]);
    t.wait(60_000);
    await send('s2');
    const { contexts } = t.processor as unknown as { contexts: Map<string, unknown> };
    expect([...contexts.keys()]).toEqual(['s2']);
  });

  it('หน้ามั่นใจบันทึกมาพร้อมรูปครอป 1 ไฟล์ ใช้เวลาที่ API รับภาพ', async () => {
    const t = setup();
    t.show([face(A)]);
    await expect(t.processor.process(job(5))).resolves.toEqual({
      matched: 1,
      review: 0,
      unknown: 0,
    });
    const row = t.rows.get('a')!;
    expect(row.status).toBe('present');
    expect(row.record.firstSeenAt).toEqual(new Date(job(5).receivedAt));
    expect(row.record.confidence).toBeCloseTo(1);
    expect(t.uploads).toHaveLength(1);
    expect(t.uploads[0]).toMatch(/^s1\/a-[0-9a-f-]{36}\.jpg$/);
  });

  it('คนเดิมเฟรมถัดไปไม่อัปโหลดใหม่ และไม่เปลี่ยนมาเป็นสาย', async () => {
    const t = setup();
    t.show([face(A)]);
    await t.processor.process(job(5));
    await t.processor.process(job(30));
    expect(t.rows.get('a')!.status).toBe('present');
    expect(t.uploads).toHaveLength(1);
  });

  it('คะแนนกลางเป็นรอตรวจ แล้วเจอแบบมั่นใจทีหลังแทนที่และลบรูปเก่า', async () => {
    const t = setup();
    t.show([face(between)]);
    await expect(t.processor.process(job(5))).resolves.toMatchObject({ review: 1 });
    expect(t.rows.get('a')!.status).toBe('pending');
    const oldPath = t.uploads[0];

    t.show([face(A)]);
    await t.processor.process(job(10));
    expect(t.rows.get('a')!.status).toBe('present');
    expect(t.removed).toEqual([oldPath]);
  });

  it('รอตรวจตั้งแต่ยังมาทัน แล้วเจอแบบมั่นใจหลังเลยเกณฑ์สาย เก็บรูปและเวลาแรกไว้ให้อาจารย์ตัดสิน', async () => {
    const t = setup();
    t.show([face(between)]);
    await t.processor.process(job(5));
    const first = t.rows.get('a')!;
    t.show([face(A)]);
    await t.processor.process(job(20));
    expect(t.rows.get('a')).toEqual(first);
    expect(t.uploads).toHaveLength(1);
    expect(t.removed).toEqual([]);
  });

  it('รอตรวจตอนสายแล้ว เจอแบบมั่นใจตอนยังสายเหมือนเดิม บันทึกว่าสายได้เลย', async () => {
    const t = setup();
    t.show([face(between)]);
    await t.processor.process(job(20));
    t.show([face(A)]);
    await t.processor.process(job(25));
    expect(t.rows.get('a')!.status).toBe('late');
  });

  it('face service ล่มช่วงต้นคาบ คนที่มาทันไม่กลายเป็นสายตอนระบบกลับมา และบอร์ดไม่ต้องซูมซ้ำ', async () => {
    const t = setup();
    t.verifyAs(async () => {
      throw new Error('face down');
    });
    await t.processor.process(boardJob(5, [face(A)]));
    expect(t.rows.get('a')!.status).toBe('pending');
    t.verifyAs(async () => A);
    await t.processor.process(boardJob(20, [face(A)]));
    expect(t.rows.get('a')).toMatchObject({
      status: 'pending',
      firstSeenAt: new Date(START.getTime() + 5 * 60_000),
    });
    expect(t.faceResults.get('cam1', FRAME_ID)).toMatchObject([{ kind: 'match', settled: true }]);
  });

  it('ที่เก็บรูปล่ม ยังเช็กชื่อได้ทุกคนในเฟรม และหน้าไม่รู้จักเก็บใหม่ตอนกลับมา', async () => {
    const t = setup();
    t.breakUploads(true);
    t.show([face(stranger), face(A), face(B)]);
    await t.processor.process(job(5));
    expect(t.rows.get('a')).toMatchObject({ status: 'present', imagePath: null });
    expect(t.rows.get('b')).toMatchObject({ status: 'present', imagePath: null });
    expect(t.unknowns).toEqual([]);
    t.breakUploads(false);
    await t.processor.process(job(6));
    expect(t.unknowns).toHaveLength(1);
  });

  it('จดคนที่ไม่รู้จักไม่สำเร็จ ลบรูปที่เพิ่งเก็บทิ้ง แล้วเก็บใหม่ภาพถัดไป', async () => {
    const t = setup();
    t.breakUnknowns(true);
    t.show([face(stranger)]);
    await t.processor.process(job(5)).catch(() => undefined);
    expect(t.uploads).toHaveLength(1);
    expect(t.removed).toEqual(t.uploads);
    t.breakUnknowns(false);
    await t.processor.process(job(6));
    expect(t.unknowns).toHaveLength(1);
  });

  it('ถามแถวเช็กชื่อครั้งเดียวต่อเฟรม และไม่ถามเมื่อไม่รู้จักใครเลย', async () => {
    const t = setup();
    t.show([face(A), face(B), face(A)]);
    await t.processor.process(job(5));
    expect(t.finds).toEqual([['a', 'b']]);
    expect(t.uploads).toHaveLength(2);
    t.show([face(stranger)]);
    await t.processor.process(job(6));
    expect(t.finds).toHaveLength(1);
  });

  it('อ่านแถวเช็กชื่อไม่ได้ ไม่เขียนทับอะไร', async () => {
    const t = setup();
    t.breakFind();
    t.show([face(A)]);
    await expect(t.processor.process(job(5))).rejects.toThrow('db down');
    expect(t.uploads).toEqual([]);
  });

  it('แถวที่อาจารย์แก้แล้ว กล้องไม่แตะ', async () => {
    const t = setup();
    t.show([face(between)]);
    await t.processor.process(job(5));
    t.teacherEdits('a');
    t.show([face(A)]);
    await t.processor.process(job(6));
    expect(t.rows.get('a')!.status).toBe('pending');
    expect(t.uploads).toHaveLength(1);
  });

  it('หน้าที่ไม่รู้จักเก็บครั้งเดียวต่อคนต่อคาบ', async () => {
    const t = setup();
    t.show([face(stranger)]);
    await t.processor.process(job(1));
    await t.processor.process(job(2));
    expect(t.unknowns).toHaveLength(1);
    expect(t.unknowns[0]).toMatch(/^s1\/unknown-[0-9a-f-]{36}\.jpg$/);
    expect(t.rows.size).toBe(0);
  });

  it('คนที่ลงทะเบียนไม่ครบทุกท่าไม่ถูกเอามาเทียบ', async () => {
    const t = setup({ complete: ['b'] });
    t.show([face(A)]);
    await expect(t.processor.process(job(1))).resolves.toMatchObject({ unknown: 1 });
    expect(t.rows.size).toBe(0);
  });

  it('ไม่มีใครลงทะเบียนครบ ทุกหน้าเป็นไม่รู้จัก ไม่ error', async () => {
    const t = setup({ complete: [] });
    t.show([face(A), face(B)]);
    await expect(t.processor.process(job(1))).resolves.toEqual({
      matched: 0,
      review: 0,
      unknown: 2,
    });
  });

  it('อัปโหลดรูปได้แต่บันทึกแถวพัง ลบไฟล์ที่เพิ่งอัปโหลด', async () => {
    const t = setup();
    t.breakWrites();
    t.show([face(A)]);
    await expect(t.processor.process(job(1))).rejects.toThrow('db down');
    expect(t.removed).toEqual(t.uploads);
  });

  it('ไม่มีรูปครอป ยังบันทึกผลได้โดยไม่มีรูป', async () => {
    const t = setup();
    t.show([face(A, null)]);
    await t.processor.process(job(1));
    expect(t.rows.get('a')!.imagePath).toBeNull();
    expect(t.uploads).toEqual([]);
  });

  it('อาจารย์แก้แถวระหว่างที่กล้องกำลังบันทึก ผลของอาจารย์ไม่ถูกทับ และลบรูปที่เพิ่งอัปโหลด', async () => {
    const t = setup();
    t.show([face(between)]);
    await t.processor.process(job(5));
    const pendingImage = t.uploads[0];

    t.whileWriting(() => t.teacherEdits('a'));
    t.show([face(A)]);
    await t.processor.process(job(6));
    expect(t.rows.get('a')).toMatchObject({ status: 'pending', updatedBy: 'teacher1' });
    expect(t.removed).toEqual([t.uploads[1]]);
    expect(t.removed).not.toContain(pendingImage);
  });

  it('มีแถวเกิดขึ้นก่อนกล้องเขียน (เช่นอาจารย์ตั้งสถานะเอง) ไม่เขียนทับ และลบรูปที่เพิ่งอัปโหลด', async () => {
    const t = setup();
    t.whileWriting(() => {
      t.rows.set('a', {
        status: 'absent',
        updatedBy: 'teacher1',
        imagePath: null,
        reviewReason: null,
        firstSeenAt: null,
        record: {} as CameraRecord,
      });
    });
    t.show([face(A)]);
    await t.processor.process(job(1));
    expect(t.rows.get('a')?.status).toBe('absent');
    expect(t.removed).toEqual(t.uploads);
  });

  it('คนที่อาจารย์บอกว่าไม่ใช่ ไม่ถูกเดาเป็นรอตรวจซ้ำในคาบเดิม แต่ถ้ามั่นใจยังบันทึกได้', async () => {
    const t = setup();
    t.rejected.reject('s1', 'a', context.endsAt);
    t.show([face(between)]);
    await expect(t.processor.process(job(5))).resolves.toEqual({
      matched: 0,
      review: 0,
      unknown: 1,
    });
    expect(t.rows.size).toBe(0);

    t.show([face(A)]);
    await t.processor.process(job(6));
    expect(t.rows.get('a')?.status).toBe('present');
  });
});

describe('FrameProcessor กรอบหน้าสำหรับกล้องสด', () => {
  it('เก็บกรอบทุกหน้าในเฟรมเป็นสัดส่วนของภาพ พร้อมว่าเป็นใคร/ไม่แน่ใจ/ไม่รู้จัก', async () => {
    const { processor, show, liveFaces } = setup();
    show([
      face(A, 'Y3JvcA==', [64, 48, 128, 96]),
      face(between, 'Y3JvcA==', [320, 240, 384, 288]),
      face(stranger, 'Y3JvcA==', [0, 0, 64, 48]),
    ]);
    await processor.process(job(1));
    expect(liveFaces.get('s1', new Date(job(1).receivedAt))).toEqual({
      at: new Date(job(1).receivedAt),
      mirrored: true,
      faces: [
        { box: [0.1, 0.1, 0.2, 0.2], userId: 'a', kind: 'match' },
        { box: [0.5, 0.5, 0.6, 0.6], userId: 'a', kind: 'review' },
        { box: [0, 0, 0.1, 0.1], userId: null, kind: 'unknown' },
      ],
    });
  });

  it('งานจากบอร์ด (วิดีโอไม่กลับ) เก็บ mirrored เป็น false', async () => {
    const { processor, liveFaces } = setup();
    await processor.process(resultJob(1, [face(A)]));
    expect(liveFaces.get('s1', new Date(job(1).receivedAt))?.mirrored).toBe(false);
  });

  it('เฟรมที่ไม่มีหน้า ล้างกรอบเก่า', async () => {
    const { processor, show, liveFaces } = setup();
    show([face(A)]);
    await processor.process(job(1));
    show([]);
    await processor.process(job(1));
    expect(liveFaces.get('s1', new Date(job(1).receivedAt))?.faces).toEqual([]);
  });
});

describe('FrameProcessor liveness', () => {
  const withLiveness = (embedding: number[], liveness: number | null) => ({
    ...face(embedding),
    liveness,
  });

  it('match + spoof: รอตรวจพร้อมเหตุผล spoof และกรอบเป็น review', async () => {
    const t = setup({ liveness: true });
    t.show([withLiveness(A, 0.05)]);
    await t.processor.process(job(1));
    expect(t.rows.get('a')?.record).toMatchObject({ status: 'pending', reviewReason: 'spoof' });
    expect(t.liveFaces.get('s1', new Date(job(1).receivedAt))?.faces[0]).toMatchObject({
      userId: 'a',
      kind: 'review',
    });
  });

  it('review + spoof: รอตรวจพร้อมเหตุผล spoof', async () => {
    const t = setup({ liveness: true });
    t.show([withLiveness(between, 0.05)]);
    await t.processor.process(job(1));
    expect(t.rows.get('a')?.record).toMatchObject({ status: 'pending', reviewReason: 'spoof' });
  });

  it('match + live หรือไม่มีคะแนน บันทึกตามเวลาเหมือนเดิม', async () => {
    const t = setup({ liveness: true });
    t.show([withLiveness(A, 0.9), withLiveness(B, null)]);
    await t.processor.process(job(1));
    expect(t.rows.get('a')?.record).toMatchObject({ status: 'present', reviewReason: null });
    expect(t.rows.get('b')?.record).toMatchObject({ status: 'present', reviewReason: null });
  });

  it('ปิดฟีเจอร์ คะแนน liveness ต่ำก็ไม่มีผล', async () => {
    const t = setup();
    t.show([withLiveness(A, 0.01)]);
    await t.processor.process(job(1));
    expect(t.rows.get('a')?.record).toMatchObject({ status: 'present', reviewReason: null });
  });

  it('แถว spoof อยู่แล้ว เจอคนจริงไม่ถึงรอบ ไม่แตะแถว', async () => {
    const t = setup({ liveness: true });
    t.show([withLiveness(A, 0.05)]);
    await t.processor.process(job(0));
    const before = t.rows.get('a');
    t.show([withLiveness(A, 0.9)]);
    await t.processor.process(job(1));
    await t.processor.process(job(2));
    expect(t.rows.get('a')).toBe(before);
  });

  it('คนจริงติดกันครบรอบ แทนแถว spoof โดยคิดสถานะและเวลาจากภาพแรกของรอบ', async () => {
    const t = setup({ liveness: true });
    t.show([withLiveness(A, 0.05)]);
    await t.processor.process(job(0));
    t.show([withLiveness(A, 0.9)]);
    await t.processor.process(job(14));
    await t.processor.process(job(15));
    await t.processor.process(job(17));
    expect(t.rows.get('a')?.record).toMatchObject({
      status: 'present',
      reviewReason: null,
      firstSeenAt: new Date(START.getTime() + 14 * 60_000),
    });
  });

  it('ภาพ spoof คั่นกลาง นับรอบใหม่', async () => {
    const t = setup({ liveness: true });
    t.show([withLiveness(A, 0.05)]);
    await t.processor.process(job(0));
    for (const [minute, score] of [
      [1, 0.9],
      [2, 0.9],
      [3, 0.05],
      [4, 0.9],
      [5, 0.9],
    ] as const) {
      t.show([withLiveness(A, score)]);
      await t.processor.process(job(minute));
    }
    expect(t.rows.get('a')?.record).toMatchObject({ status: 'pending', reviewReason: 'spoof' });
  });

  it('แถว present อยู่แล้ว เจอ spoof ไม่ลดสถานะ', async () => {
    const t = setup({ liveness: true });
    t.show([withLiveness(A, 0.9)]);
    await t.processor.process(job(1));
    t.show([withLiveness(A, 0.05)]);
    await t.processor.process(job(2));
    expect(t.rows.get('a')?.record).toMatchObject({ status: 'present', reviewReason: null });
  });

  it('matchLog พิมพ์คะแนน liveness', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const t = setup({ liveness: true, matchLog: true });
    t.show([withLiveness(A, 0.823), withLiveness(B, null)]);
    await t.processor.process(job(1));
    const lines = log.mock.calls.map((c) => String(c[0]));
    log.mockRestore();
    expect(lines[0]).toContain('live 0.823');
    expect(lines[1]).toMatch(/\| -$/);
  });
});

describe('FrameProcessor กล้องหน้าห้องปิดรอบนอกห้อง', () => {
  const withLiveness = (embedding: number[], liveness: number) => ({
    ...face(embedding),
    liveness,
  });

  it('match ของคนที่มีรอบเปิด ปิดรอบด้วยเวลาที่รับภาพ และเอาออกจากรายการ', async () => {
    const t = setup({ openTrips: ['a'] });
    t.show([face(A)]);
    await t.processor.process(job(30));
    expect(t.closes).toEqual([{ userId: 'a', backAt: new Date(job(30).receivedAt), by: 'front' }]);
    await expect(t.openTrips.has('s1', 'a')).resolves.toBe(false);
  });

  it('ปิดรอบได้แม้มีแถวเช็คชื่อแล้ว (record ข้าม)', async () => {
    const t = setup({ openTrips: ['a'] });
    t.show([face(A)]);
    await t.processor.process(job(5));
    t.closes.length = 0;
    await t.openTrips.add('s1', 'a');
    await t.processor.process(job(30));
    expect(t.uploads).toHaveLength(1);
    expect(t.closes).toHaveLength(1);
    await expect(t.openTrips.has('s1', 'a')).resolves.toBe(false);
  });

  it('review ไม่ปิดรอบ', async () => {
    const t = setup({ openTrips: ['a'] });
    t.show([face(between)]);
    await t.processor.process(job(30));
    expect(t.closes).toHaveLength(0);
    await expect(t.openTrips.has('s1', 'a')).resolves.toBe(true);
  });

  it('คนที่ไม่มีรอบเปิด ไม่เรียก repo', async () => {
    const t = setup({ openTrips: ['b'] });
    t.show([face(A)]);
    await t.processor.process(job(30));
    expect(t.closes).toHaveLength(0);
  });

  it('match แต่ spoof ไม่ปิดรอบ', async () => {
    const t = setup({ liveness: true, openTrips: ['a'] });
    t.show([withLiveness(A, 0.05)]);
    await t.processor.process(job(30));
    expect(t.closes).toHaveLength(0);
    await expect(t.openTrips.has('s1', 'a')).resolves.toBe(true);
  });

  it('unchecked (ปิดฟีเจอร์) ปิดรอบตามปกติ', async () => {
    const t = setup({ openTrips: ['a'] });
    t.show([withLiveness(A, 0.05)]);
    await t.processor.process(job(30));
    expect(t.closes).toHaveLength(1);
  });

  it('live ปิดรอบตามปกติ', async () => {
    const t = setup({ liveness: true, openTrips: ['a'] });
    t.show([withLiveness(A, 0.9)]);
    await t.processor.process(job(30));
    expect(t.closes).toHaveLength(1);
  });

  it('repo ไม่ปิดให้ (เวลากลับไม่เกินเวลาออก หรืออาจารย์แก้แล้ว) ไม่เอาออกจากรายการ', async () => {
    const t = setup({ openTrips: ['a'] });
    t.closeReturns(false);
    t.show([face(A)]);
    await t.processor.process(job(30));
    expect(t.closes).toHaveLength(1);
    await expect(t.openTrips.has('s1', 'a')).resolves.toBe(true);
  });

  it('ผลจากบอร์ดที่ตรวจครอปไม่ผ่าน ไม่ปิดรอบ', async () => {
    const t = setup({ openTrips: ['a'], verify: async () => null });
    await t.processor.process(resultJob(30, [face(A)]));
    expect(t.closes).toHaveLength(0);
    await expect(t.openTrips.has('s1', 'a')).resolves.toBe(true);
    expect(t.verifyCalls).toHaveLength(1); // ปิดรอบกับเขียนแถวใช้ผลตรวจเดียวกัน
    expect(t.rows.get('a')!.status).toBe('pending');
  });

  it('ผลจากบอร์ดที่ไม่มีครอป ไม่ปิดรอบ', async () => {
    const t = setup({ openTrips: ['a'] });
    await t.processor.process(resultJob(30, [face(A, null)]));
    expect(t.closes).toHaveLength(0);
    await expect(t.openTrips.has('s1', 'a')).resolves.toBe(true);
  });

  it('ผลจากบอร์ดที่ตรวจครอปผ่าน ปิดรอบ', async () => {
    const t = setup({ openTrips: ['a'] });
    await t.processor.process(resultJob(30, [face(A)]));
    expect(t.closes).toEqual([
      { userId: 'a', backAt: new Date(resultJob(30, []).receivedAt), by: 'front' },
    ]);
    expect(t.verifyCalls).toHaveLength(1);
    await expect(t.openTrips.has('s1', 'a')).resolves.toBe(false);
    expect(t.rows.get('a')!.status).toBe('late');
  });

  it('ผลจากบอร์ดที่มีแถวแล้ว ตรวจครอปเฉพาะตอนมีรอบเปิด', async () => {
    const t = setup({ openTrips: ['a'] });
    await t.processor.process(resultJob(5, [face(A)]));
    expect(t.verifyCalls).toHaveLength(1);
    await t.processor.process(resultJob(6, [face(A)])); // ไม่มีรอบเปิดแล้ว แถวมาแล้ว -> ไม่ตรวจ
    expect(t.verifyCalls).toHaveLength(1);
    await t.openTrips.add('s1', 'a');
    t.verifyAs(async () => null);
    await t.processor.process(resultJob(30, [face(A)]));
    expect(t.verifyCalls).toHaveLength(2);
    expect(t.closes).toHaveLength(1); // ครั้งแรกเท่านั้น
    await expect(t.openTrips.has('s1', 'a')).resolves.toBe(true);
    expect(t.rows.get('a')!.status).toBe('present');
  });

  describe('เวลากลับจากขาเข้าประตู', () => {
    const minute = (m: number) => new Date(START.getTime() + m * 60_000);
    const enter = (t: ReturnType<typeof setup>, m: number) =>
      t.entries.add('s1', minute(m), context.endsAt);

    it('back_time_uses_entry_within_3_min', async () => {
      const t = setup({ openTrips: ['a'] });
      enter(t, 26);
      enter(t, 28); // ขาเข้าล่าสุดก่อนเห็น
      await t.processor.process(resultJob(30, [face(A)]));
      expect(t.closes).toEqual([{ userId: 'a', backAt: minute(28), by: 'front' }]);
      await expect(t.openTrips.has('s1', 'a')).resolves.toBe(false);
    });

    it('back_time_falls_back_to_seen_at_after_3_min', async () => {
      const t = setup({ openTrips: ['a'] });
      enter(t, 26.9);
      await t.processor.process(resultJob(30, [face(A)]));
      expect(t.closes).toEqual([{ userId: 'a', backAt: minute(30), by: 'front' }]);
    });

    it('ขาเข้าหลังเวลาที่เห็นไม่นับ', async () => {
      const t = setup({ openTrips: ['a'] });
      enter(t, 30.5);
      await t.processor.process(resultJob(30, [face(A)]));
      expect(t.closes).toEqual([{ userId: 'a', backAt: minute(30), by: 'front' }]);
    });

    it('ปิดด้วยเวลาขาเข้าไม่ได้ (ขาเข้าก่อนเวลาออก) ลองใหม่ด้วยเวลาที่เห็น', async () => {
      const t = setup({ openTrips: ['a'] });
      enter(t, 29);
      t.closeWhen((backAt) => backAt.getTime() === minute(30).getTime());
      await t.processor.process(resultJob(30, [face(A)]));
      expect(t.closes.map((c) => c.backAt)).toEqual([minute(29), minute(30)]);
      await expect(t.openTrips.has('s1', 'a')).resolves.toBe(false);
    });

    it('ตรวจครอปไม่ผ่าน ไม่ปิดรอบแม้มีขาเข้า', async () => {
      const t = setup({ openTrips: ['a'], verify: async () => null });
      enter(t, 29);
      await t.processor.process(resultJob(30, [face(A)]));
      expect(t.closes).toHaveLength(0);
    });

    it('ภาพจากเว็บแคมใช้เวลาที่เห็นเหมือนเดิม', async () => {
      const t = setup({ openTrips: ['a'] });
      enter(t, 29);
      t.show([face(A)]);
      await t.processor.process(job(30));
      expect(t.closes).toEqual([{ userId: 'a', backAt: minute(30), by: 'front' }]);
    });
  });

  describe('ตอนกล้องมองประตู (เห็นคนที่ยืนนอกห้องได้)', () => {
    const at = (s: number) => new Date(START.getTime() + s * 1000);
    const enter = (t: ReturnType<typeof setup>, s: number) =>
      t.entries.add('s1', at(s), context.endsAt);
    const doorJob = (s: number, faces: DetectedFace[]) =>
      boardJob(s / 60, faces, { preset: '26', atDoor: true });

    it('ไม่มีใครเดินเข้า ไม่ปิดรอบ', async () => {
      const t = setup({ openTrips: ['a'] });
      await t.processor.process(doorJob(600, [face(A)]));
      await t.processor.process(doorJob(601, [face(A)]));
      expect(t.closes).toHaveLength(0);
      await expect(t.openTrips.has('s1', 'a')).resolves.toBe(true);
    });

    it('เห็นหน้าหลังเดินเข้า ปิดด้วยเวลาเข้า', async () => {
      const t = setup({ openTrips: ['a'] });
      enter(t, 598);
      await t.processor.process(doorJob(600, [face(A)]));
      expect(t.closes).toEqual([{ userId: 'a', backAt: at(598), by: 'front' }]);
      await expect(t.openTrips.has('s1', 'a')).resolves.toBe(false);
    });

    it('สัญญาณเดินเข้ามาถึงช้ากว่าภาพ ปิดที่เฟรมถัดไปแม้ไม่มีหน้าแล้ว', async () => {
      const t = setup({ openTrips: ['a'] });
      await t.processor.process(doorJob(600, [face(A)]));
      enter(t, 599);
      await t.processor.process(doorJob(604, []));
      expect(t.closes).toEqual([{ userId: 'a', backAt: at(599), by: 'front' }]);
      await t.processor.process(doorJob(605, []));
      expect(t.closes).toHaveLength(1);
    });

    it('เห็นหน้าก่อนข้ามเส้นไม่กี่วินาที ปิดได้', async () => {
      const t = setup({ openTrips: ['a'] });
      await t.processor.process(doorJob(600, [face(A)]));
      enter(t, 603);
      await t.processor.process(doorJob(604, []));
      expect(t.closes).toEqual([{ userId: 'a', backAt: at(603), by: 'front' }]);
    });

    it('ขาเข้าห่างจากตอนเห็นหน้า ไม่ใช่ของคนนี้', async () => {
      const t = setup({ openTrips: ['a'] });
      enter(t, 580); // 20 วิ ก่อนเห็น
      await t.processor.process(doorJob(600, [face(A)]));
      enter(t, 606); // 6 วิ หลังเห็น
      await t.processor.process(doorJob(607, []));
      expect(t.closes).toHaveLength(0);
    });

    it('ขาเข้าก่อนเวลาออก ไม่ใช้ และไม่ใช้เวลาที่เห็นแทน', async () => {
      const t = setup({ openTrips: ['a'], outAt: at(595) });
      enter(t, 590);
      await t.processor.process(doorJob(600, [face(A)]));
      await t.processor.process(doorJob(601, [face(A)]));
      expect(t.closes).toHaveLength(0);
      expect(t.tripLists.n).toBe(1); // ไม่ถามฐานข้อมูลทุกเฟรม
      enter(t, 640);
      await t.processor.process(doorJob(641, [face(A)]));
      expect(t.closes.map((c) => c.backAt)).toEqual([at(640)]);
    });

    const verifyBoth = async (crop: Buffer) => (crop.toString() === 'b' ? B : A);
    const faceB = face(B, Buffer.from('b').toString('base64'));

    it('รอสองคน เดินเข้าครั้งเดียว ยังไม่ปิดให้ใคร แล้วปิดให้คนที่ไม่ได้ยืนอยู่ต่อ', async () => {
      const t = setup({ openTrips: ['a', 'b'], verify: verifyBoth });
      await t.processor.process(doorJob(600, [face(A), faceB]));
      enter(t, 602);
      await t.processor.process(doorJob(603, [face(A), faceB]));
      expect(t.closes).toHaveLength(0);
      // a ยังยืนอยู่นอกห้อง ส่วน b เข้าไปแล้ว
      for (let s = 604; s < 625; s++) await t.processor.process(doorJob(s, [face(A)]));
      expect(t.closes).toEqual([{ userId: 'b', backAt: at(602), by: 'front' }]);
      await expect(t.openTrips.has('s1', 'a')).resolves.toBe(true);
    });

    it('เข้าสองคนติดกัน ปิดคนละขาเข้า', async () => {
      const t = setup({ openTrips: ['a', 'b'], verify: verifyBoth });
      enter(t, 598);
      enter(t, 599);
      await t.processor.process(doorJob(600, [face(A), faceB]));
      expect(t.closes.map((c) => c.userId).sort()).toEqual(['a', 'b']);
      expect(t.closes.map((c) => c.backAt.getTime()).sort()).toEqual([
        at(598).getTime(),
        at(599).getTime(),
      ]);
    });

    it('ขาเข้าที่ปิดรอบคนหนึ่งไปแล้ว ใช้ปิดให้อีกคนไม่ได้', async () => {
      const t = setup({ openTrips: ['a', 'b'], verify: verifyBoth });
      enter(t, 598);
      await t.processor.process(doorJob(600, [face(A)]));
      await t.processor.process(doorJob(601, [faceB]));
      expect(t.closes.map((c) => c.userId)).toEqual(['a']);
    });

    it('คนที่อาจารย์ปิดรอบให้แล้ว ไม่ทำให้อีกคนค้าง', async () => {
      const t = setup({ openTrips: ['a', 'b'], verify: verifyBoth });
      await t.processor.process(doorJob(600, [face(A), faceB]));
      await t.openTrips.remove('s1', 'a');
      enter(t, 602);
      await t.processor.process(doorJob(603, []));
      expect(t.closes).toEqual([{ userId: 'b', backAt: at(602), by: 'front' }]);
    });

    it('ขาเข้าของคนที่เห็นในห้องแล้ว ใช้ปิดให้คนหน้าประตูไม่ได้', async () => {
      const t = setup({ openTrips: ['a', 'b'], verify: verifyBoth });
      enter(t, 598);
      await t.processor.process(boardJob(10, [face(A)], { preset: '27' }));
      await t.processor.process(doorJob(601, [faceB]));
      expect(t.closes).toEqual([{ userId: 'a', backAt: at(598), by: 'front' }]);
    });

    it('ยืนนอกประตูนาน ตรวจครอปซ้ำไม่เกินทุก 30 วิ', async () => {
      const t = setup({ openTrips: ['a'] });
      await t.processor.process(doorJob(600, [face(A)]));
      const first = t.verifyCalls.length;
      for (let s = 601; s < 630; s++) await t.processor.process(doorJob(s, [face(A)]));
      expect(t.verifyCalls).toHaveLength(first);
      await t.processor.process(doorJob(630, [face(A)]));
      expect(t.verifyCalls).toHaveLength(first + 1);
    });

    it('ตรวจครอปไม่ผ่าน ไม่ปิดรอบแม้มีคนเดินเข้า', async () => {
      const t = setup({ openTrips: ['a'], verify: async () => null });
      enter(t, 599);
      await t.processor.process(doorJob(600, [face(A)]));
      expect(t.closes).toHaveLength(0);
    });

    it('ปิดรอบพัง log แล้วลองใหม่เฟรมถัดไป', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const t = setup({ openTrips: ['a'] });
      enter(t, 599);
      t.closeFailsFor('a');
      await t.processor.process(doorJob(600, [face(A)]));
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
      t.closeFailsFor('');
      await t.processor.process(doorJob(601, []));
      expect(t.closes).toEqual([{ userId: 'a', backAt: at(599), by: 'front' }]);
    });

    it('เห็นที่โซนอื่นในห้อง ปิดด้วยเวลาที่เห็นเหมือนเดิม', async () => {
      const t = setup({ openTrips: ['a'] });
      await t.processor.process(boardJob(10, [face(A)], { preset: '27' }));
      expect(t.closes).toEqual([{ userId: 'a', backAt: at(600), by: 'front' }]);
    });
  });

  it('closeTrip พัง log แล้วเช็คชื่อหน้าอื่นในเฟรมต่อ', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const t = setup({ openTrips: ['a'] });
    t.closeFailsFor('a');
    t.show([face(A), face(B)]);
    await expect(t.processor.process(job(30))).resolves.toMatchObject({ matched: 2 });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    expect(t.rows.get('a')!.status).toBe('late');
    expect(t.rows.get('b')!.status).toBe('late');
    await expect(t.openTrips.has('s1', 'a')).resolves.toBe(true);
  });

  it('OpenTrips.has โยน error (โหลดจากฐานข้อมูลไม่ได้) log แล้วเช็คชื่อต่อ', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const t = setup({ openTrips: ['a'] });
    t.loadFails();
    t.show([face(A), face(B)]);
    await expect(t.processor.process(job(30))).resolves.toMatchObject({ matched: 2 });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    expect(t.closes).toHaveLength(0);
    expect(t.rows.get('a')!.status).toBe('late');
    expect(t.rows.get('b')!.status).toBe('late');
  });
});

describe('FrameProcessor ผลรายหน้าให้บอร์ดตัดสินซูม', () => {
  const res = (
    kind: FaceResult['kind'],
    settled = false,
    liveness: FaceResult['liveness'] = 'unchecked',
  ): FaceResult => ({ kind, settled, liveness });
  const withLiveness = (embedding: number[], liveness: number | null) => ({
    ...face(embedding),
    liveness,
  });
  const decideOnly = (n: number) =>
    Array.from({ length: n }, () => ({ decideOnly: true, smallFace: false }));

  it('decide_only_face_writes_nothing', async () => {
    const t = setup({ openTrips: ['a'] });
    await t.processor.process(
      boardJob(30, [face(A), face(stranger), face(between)], {
        preset: 'p1',
        flags: decideOnly(3),
      }),
    );
    expect(t.rows.size).toBe(0);
    expect(t.unknowns).toEqual([]);
    expect(t.uploads).toEqual([]);
    expect(t.closes).toEqual([]);
    expect(t.verifyCalls).toEqual([]);
    await expect(t.openTrips.has('s1', 'a')).resolves.toBe(true);
    expect(t.zones.get('s1', 'a')).toBeNull();
    // ยังวิเคราะห์ให้บอร์ดตัดสิน
    expect(t.faceResults.get('cam1', FRAME_ID)).toEqual([
      res('match'),
      res('unknown'),
      res('review'),
    ]);
  });

  it('decideOnly เฉพาะหน้าที่ติดป้าย หน้าอื่นในเฟรมบันทึกตามปกติ', async () => {
    const t = setup();
    await t.processor.process(
      boardJob(5, [face(A), face(stranger)], {
        flags: [
          { decideOnly: false, smallFace: false },
          { decideOnly: true, smallFace: false },
        ],
      }),
    );
    expect(t.rows.get('a')!.status).toBe('present');
    expect(t.unknowns).toEqual([]);
  });

  it('results_available_by_frame_id_after_processing', async () => {
    const t = setup();
    await t.processor.process(boardJob(5, [face(A), face(stranger)], { preset: 'p1' }));
    expect(t.faceResults.get('cam1', FRAME_ID)).toEqual([res('match', true), res('unknown')]);
  });

  it('เฟรมไม่มีหน้า เก็บผลเป็นรายการว่าง', async () => {
    const t = setup();
    await t.processor.process(boardJob(5, []));
    expect(t.faceResults.get('cam1', FRAME_ID)).toEqual([]);
  });

  it('results_null_before_processing_or_unknown_frame', async () => {
    const t = setup();
    expect(t.faceResults.get('cam1', FRAME_ID)).toBeNull();
    await t.processor.process(boardJob(5, [face(A)]));
    expect(t.faceResults.get('cam1', '11111111-1111-4111-8111-111111111111')).toBeNull();
    expect(t.faceResults.get('cam2', FRAME_ID)).toBeNull();
  });

  it('liveness: spoof เป็น review+spoof · smallFace และปิดโมเดลเป็น unchecked', async () => {
    const t = setup({ liveness: true });
    await t.processor.process(
      boardJob(5, [withLiveness(A, 0.05), withLiveness(B, null), withLiveness(A, 0.9)], {
        flags: [
          { decideOnly: false, smallFace: false },
          { decideOnly: false, smallFace: true },
          { decideOnly: false, smallFace: true },
        ],
      }),
    );
    const [spoof, small, smallWithScore] = t.faceResults.get('cam1', FRAME_ID)!;
    expect(spoof).toEqual(res('review', false, 'spoof'));
    expect(small.liveness).toBe('unchecked');
    expect(smallWithScore.liveness).toBe('unchecked');

    const off = setup();
    await off.processor.process(boardJob(5, [withLiveness(A, 0.05)]));
    expect(off.faceResults.get('cam1', FRAME_ID)).toEqual([res('match', true, 'unchecked')]);
  });

  it('settled_false_for_pending_and_open_trip', async () => {
    // ตรวจครอปไม่ผ่าน -> ลงรอตรวจ -> review ไม่ settled
    const failed = setup({ verify: async () => null });
    await failed.processor.process(boardJob(5, [face(A)]));
    expect(failed.rows.get('a')!.status).toBe('pending');
    expect(failed.faceResults.get('cam1', FRAME_ID)).toEqual([res('review')]);

    // คะแนนกลาง
    const review = setup();
    await review.processor.process(boardJob(5, [face(between)]));
    expect(review.faceResults.get('cam1', FRAME_ID)).toEqual([res('review')]);

    // แถว spoof ค้างรอตรวจ เจอ match คนจริงยังไม่ครบรอบ -> match แต่ไม่ settled
    const pending = setup({ liveness: true });
    await pending.processor.process(boardJob(5, [withLiveness(A, 0.05)]));
    await pending.processor.process(boardJob(6, [withLiveness(A, 0.9)]));
    expect(pending.rows.get('a')!.status).toBe('pending');
    expect(pending.faceResults.get('cam1', FRAME_ID)).toEqual([res('match', false, 'live')]);

    // มาแล้วแต่มีรอบนอกห้องเปิดที่ปิดไม่ได้
    const out = setup();
    await out.processor.process(boardJob(5, [face(A)]));
    await out.openTrips.add('s1', 'a');
    out.closeReturns(false);
    await out.processor.process(boardJob(30, [face(A)]));
    expect(out.rows.get('a')!.status).toBe('present');
    expect(out.faceResults.get('cam1', FRAME_ID)).toEqual([res('match')]);
  });

  it('settled_true_for_present', async () => {
    const t = setup();
    await t.processor.process(boardJob(5, [face(A)]));
    expect(t.faceResults.get('cam1', FRAME_ID)).toEqual([res('match', true)]);
    // เฟรมถัดไป แถวมีแล้ว ไม่ต้องตรวจครอปซ้ำ ยัง settled
    await t.processor.process(boardJob(6, [face(A)]));
    expect(t.verifyCalls).toHaveLength(1);
    expect(t.faceResults.get('cam1', FRAME_ID)).toEqual([res('match', true)]);

    const late = setup({ verify: async () => B });
    await late.processor.process(boardJob(20, [face(B)]));
    expect(late.rows.get('b')!.status).toBe('late');
    expect(late.faceResults.get('cam1', FRAME_ID)).toEqual([res('match', true)]);

    // กลับจากนอกห้องแล้ว (ปิดรอบได้) settled อีก
    const back = setup();
    await back.processor.process(boardJob(5, [face(A)]));
    await back.openTrips.add('s1', 'a');
    await back.processor.process(boardJob(30, [face(A)]));
    expect(back.closes).toHaveLength(1);
    expect(back.faceResults.get('cam1', FRAME_ID)).toEqual([res('match', true)]);
  });

  it('settled เป็น false เมื่ออ่านแถวหรือรอบนอกห้องไม่ได้ ไม่ทำให้เฟรมพัง', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const t = setup();
    t.loadFails();
    await t.processor.process(boardJob(5, [face(A)]));
    expect(t.rows.get('a')!.status).toBe('present');
    expect(t.faceResults.get('cam1', FRAME_ID)).toEqual([res('match')]);
  });

  it('จำโซนจาก match ในห้องเท่านั้น', async () => {
    const t = setup({ liveness: true });
    // B: ครอปตรวจได้ A -> ไม่ผ่าน ไม่จำโซน · คะแนนกลางไม่จำ · spoof ไม่จำ
    await t.processor.process(boardJob(5, [face(A), face(B), face(between)], { preset: 'p1' }));
    expect(t.zones.get('s1', 'a')).toBe('p1');
    expect(t.zones.get('s1', 'b')).toBeNull();

    // หน้า decideOnly ไม่เปลี่ยนโซน
    await t.processor.process(boardJob(6, [face(A)], { preset: 'p2', flags: decideOnly(1) }));
    expect(t.zones.get('s1', 'a')).toBe('p1');

    // เช็กชื่อที่ประตูแล้วเข้าไปนั่ง เฟรมหลังไม่ตรวจครอปแล้ว แต่ต้องรู้ว่านั่งโซนไหน
    await t.processor.process(boardJob(7, [face(A)], { preset: 'p3' }));
    expect(t.zones.get('s1', 'a')).toBe('p3');
    // มุมประตูไม่ใช่ที่นั่ง
    await t.processor.process(boardJob(8, [face(A)], { preset: 'door', atDoor: true }));
    expect(t.zones.get('s1', 'a')).toBe('p3');

    // กลับจากนอกห้อง ตรวจครอปผ่านตอนปิดรอบ -> จำโซนใหม่
    await t.openTrips.add('s1', 'a');
    await t.processor.process(boardJob(30, [face(A)], { preset: 'p4' }));
    expect(t.zones.get('s1', 'a')).toBe('p4');

    const spoof = setup({ liveness: true });
    await spoof.processor.process(boardJob(5, [withLiveness(A, 0.05)], { preset: 'p1' }));
    expect(spoof.zones.get('s1', 'a')).toBeNull();
  });

  it('งานภาพจากเว็บแคมและงานบอร์ดที่ไม่มี frameId ไม่เก็บผลและไม่จำโซน', async () => {
    const t = setup();
    const put = vi.spyOn(t.faceResults, 'put');
    const set = vi.spyOn(t.zones, 'set');
    t.show([face(A), face(stranger)]);
    await expect(t.processor.process(job(5))).resolves.toEqual({
      matched: 1,
      review: 0,
      unknown: 1,
    });
    await t.processor.process(resultJob(6, [face(B)]));
    expect(put).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(t.rows.get('a')!.status).toBe('present');
  });
});

describe('FrameProcessor ฝากแจ้งเตือนนักศึกษา', () => {
  const told = (t: ReturnType<typeof setup>) => t.notices.checkedIn.mock.calls.map((call) => (call as unknown[])[0]);
  const seen = (minute: number) => new Date(START.getTime() + minute * 60_000);

  it('มาทันหรือมาสายบอกครั้งเดียว ภาพถัดไปไม่บอกซ้ำ', async () => {
    const t = setup();
    t.show([face(A)]);
    await t.processor.process(job(5));
    await t.processor.process(job(6));
    t.show([face(B)]);
    await t.processor.process(job(20));
    expect(told(t)).toEqual([
      { sessionId: 's1', courseId: 'c1', studentId: 'a', status: 'present', seenAt: seen(5) },
      { sessionId: 's1', courseId: 'c1', studentId: 'b', status: 'late', seenAt: seen(20) },
    ]);
  });

  it('รอตรวจ คนแปลกหน้า และมาหลังตัดขาด ไม่บอก', async () => {
    const t = setup();
    t.show([face(between), face(stranger)]);
    await t.processor.process(job(5));
    expect(t.rows.get('a')!.status).toBe('pending');
    t.show([face(B)]);
    await t.processor.process(job(180));
    expect(t.rows.get('b')!.status).toBe('absent');
    expect(told(t)).toEqual([]);
  });

  it('รอตรวจอยู่แล้วกล้องเห็นชัดขึ้น บอกตอนนั้น', async () => {
    const t = setup();
    t.show([face(between)]);
    await t.processor.process(job(5));
    t.show([face(A)]);
    await t.processor.process(job(6));
    expect(told(t)).toEqual([{ sessionId: 's1', courseId: 'c1', studentId: 'a', status: 'present', seenAt: seen(6) }]);
  });

  it('บันทึกไม่ได้เพราะอาจารย์ลงให้ก่อน ไม่บอก', async () => {
    const t = setup();
    t.show([face(between)]);
    await t.processor.process(job(5));
    t.show([face(A)]);
    t.whileWriting(() => t.teacherEdits('a'));
    await t.processor.process(job(6));
    expect(told(t)).toEqual([]);
  });

  it('แจ้งเตือนค้าง การเช็กชื่อไม่รอ', async () => {
    const t = setup();
    t.notices.checkedIn.mockReturnValue(new Promise<void>(() => {}));
    t.show([face(A)]);
    await expect(t.processor.process(job(5))).resolves.toMatchObject({ matched: 1 });
  });
});
