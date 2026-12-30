import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type {
  AttendanceRepo,
  AttendanceRow,
  FaceEmbedding,
} from './../src/attendance/attendance.repo.js';
import { ATTENDANCE_REPO } from './../src/attendance/attendance.repo.js';
import { FaceResults } from './../src/attendance/face-results.js';
import { FRAME_QUEUE, type FrameJob } from './../src/attendance/frame-queue.js';
import { FRAME_DEPS, FrameProcessor, type FrameDeps } from './../src/attendance/frame.processor.js';
import { LiveFaces } from './../src/attendance/live-faces.js';
import { LiveStreaks } from './../src/attendance/live-streaks.js';
import { RejectedGuesses } from './../src/attendance/rejected-guesses.js';
import { NoticeQueue } from '../src/notices/notice-queue.js';
import { StudentZones } from './../src/attendance/student-zones.js';
import { ZONE_VISITS, ZoneVisits } from './../src/attendance/zone-visits.js';
import { CameraController } from './../src/camera/camera.controller.js';
import { CameraGuard } from './../src/camera/camera.guard.js';
import { CAMERA_REPO, type CameraRepo } from './../src/camera/camera.repo.js';
import { CameraService } from './../src/camera/camera.service.js';
import { hashToken } from './../src/camera/camera-token.js';
import { SetupCommands } from './../src/camera/setup-commands.js';
import { CLOCK } from './../src/common/clock.js';
import { configureApp } from './../src/app.setup.js';
import { APP_CONFIG } from './../src/config/config.js';
import { DoorEntries } from './../src/door/door-entries.js';
import { DOOR_DEPS, DoorProcessor, type DoorDeps } from './../src/door/door.processor.js';
import { DOOR_REPO, type DoorRepo, type StoredTrip } from './../src/door/door.repo.js';
import { OpenTrips } from './../src/door/open-trips.js';

// flow ของกล้อง 3 ตัวผ่าน HTTP จริง: guard, CameraService, FrameProcessor, DoorProcessor, ZoneVisits ของจริง
// ฐานข้อมูล, face service และคิวเป็นของปลอมในหน่วยความจำ (คิวประมวลผลทันที)
// - กล้องเช็คชื่อ (front): เช็คชื่อ และเห็นคนที่กลับเข้าห้องแล้วปิดรอบนอกห้อง
// - กล้องประตู (door): จับคนออก (เปิดรอบ) และนับคนเข้า (ไม่เปิดรอบ ไม่ปิดรอบเอง)
// - กล้องหน้าห้อง (overview): ส่งวิดีโออย่างเดียว ไม่เช็คชื่อ ไม่แตะรอบนอกห้อง
describe('flow กล้อง 3 ตัว (e2e)', () => {
  const START = new Date('2026-10-22T02:00:00Z'); // 09:00
  const at = (minute: number, second = 0) =>
    new Date(START.getTime() + minute * 60_000 + second * 1000);

  // คนในรูปบอกด้วยไบต์หลังหัว JPEG: a, b หรือ x (คนนอก)
  const PEOPLE = ['a', 'b', 'x'] as const;
  type Person = (typeof PEOPLE)[number];
  const embeddingOf = (who: Person) =>
    Array.from({ length: 512 }, (_, i) => (i === PEOPLE.indexOf(who) ? 1 : 0));
  const jpegOf = (who: Person) => {
    const bytes = Buffer.alloc(400, 1);
    bytes.set([0xff, 0xd8, 0xff, who.charCodeAt(0)]);
    return bytes;
  };
  const whoIn = (image: Buffer) => PEOPLE.find((p) => p.charCodeAt(0) === image[3]) ?? null;

  const ZONE = '1';
  const REST = '9';
  const FRAME_ID = '0b6f3c1e-9a43-4d4e-8f0a-2c5d7e9b1a34';

  let app: INestApplication<App>;
  let now: Date;
  let rows: Map<string, AttendanceRow>;
  let trips: StoredTrip[];
  let roomHasOverview: boolean;
  let hasClass: boolean;

  const server = () => app.getHttpServer();

  // หน้าหนึ่งหน้าที่บอร์ดส่ง: บอร์ดบอกว่าเป็นใคร (embedding) และรูปครอปเป็นใครจริง
  interface BoardFace {
    embedding: number[];
    crop: Person;
  }
  const seen = (who: Person, crop: Person = who): BoardFace => ({
    embedding: embeddingOf(who),
    crop,
  });

  // บอร์ดกล้องเช็คชื่อส่งผลหน้าที่ preset ที่หันอยู่
  const facesFrom = (preset: string, people: (Person | BoardFace)[], model = 'buffalo_l') =>
    request(server())
      .post('/camera/faces')
      .set('X-Camera-Token', 'checkin')
      .send({
        model,
        width: 1920,
        height: 1080,
        frameId: FRAME_ID,
        preset,
        faces: people.map((p) => {
          const face = typeof p === 'string' ? seen(p) : p;
          return {
            bbox: [100, 100, 300, 300],
            detScore: 0.9,
            embedding: face.embedding,
            liveness: null,
            crop: jpegOf(face.crop).toString('base64'),
          };
        }),
      });

  const doorOut = (who: Person) =>
    request(server())
      .post('/camera/door')
      .set('X-Camera-Token', 'door')
      .field('direction', 'out')
      .attach('images', jpegOf(who), { filename: 'out.jpg', contentType: 'image/jpeg' });

  const doorIn = (crossedAt?: Date) => {
    const req = request(server())
      .post('/camera/door')
      .set('X-Camera-Token', 'door')
      .field('direction', 'in');
    return crossedAt ? req.field('at', crossedAt.toISOString()) : req;
  };

  const openTripOf = (userId: string) => trips.find((t) => t.userId === userId && !t.backAt);

  beforeEach(async () => {
    now = at(5);
    rows = new Map();
    trips = [];
    roomHasOverview = true;
    hasClass = true;

    const cameras: Record<string, { id: string; kind: 'front' | 'door' | 'overview' }> = {
      [hashToken('checkin')]: { id: 'cam-checkin', kind: 'front' },
      [hashToken('door')]: { id: 'cam-door', kind: 'door' },
      [hashToken('overview')]: { id: 'cam-overview', kind: 'overview' },
    };
    const cameraRepo: CameraRepo = {
      findByTokenHash: async (hash) => (cameras[hash] ? { ...cameras[hash], roomId: 'r1' } : null),
      findById: async () => null,
      touch: async () => undefined,
      roomHasOverview: async () => roomHasOverview,
      liveSession: async () =>
        hasClass
          ? { id: 's1', courseCode: 'CS101', courseName: 'ทดสอบ', startsAt: START, endsAt: at(180) }
          : null,
      zones: async () => ({
        restPreset: REST,
        zones: [{ name: 'กลางห้อง', widePreset: ZONE, zooms: [] }],
      }),
      sessionRules: async () => ({
        session: {
          kind: 'class',
          lateAfterMin: null,
          absentAfterMin: null,
          outOfRoomLimitMin: null,
        },
        course: { lateAfterMin: 15, absentAfterMin: 30, outOfRoomLimitMin: 15 },
      }),
    };

    const gallery: FaceEmbedding[] = (['a', 'b'] as const).flatMap((userId) =>
      ['front', 'left', 'right', 'up', 'down'].map((pose) => ({
        userId,
        pose,
        embedding: embeddingOf(userId),
      })),
    );
    const attendanceRepo: AttendanceRepo = {
      sessionContext: async () => ({
        courseId: 'c1',
        startsAt: START,
        endsAt: at(180),
        rules: { lateAfterMin: 15, absentAfterMin: 30, outOfRoomLimitMin: 15 },
      }),
      faceEmbeddings: async (userIds) => gallery.filter((e) => userIds.includes(e.userId)),
      findMany: async (_s, userIds) =>
        new Map(userIds.flatMap((id) => (rows.has(id) ? [[id, rows.get(id)!] as const] : []))),
      insertIfAbsent: async (record) => {
        if (rows.has(record.userId)) return false;
        rows.set(record.userId, {
          status: record.status,
          updatedBy: null,
          imagePath: record.imagePath,
          reviewReason: record.reviewReason,
          firstSeenAt: record.firstSeenAt,
        });
        return true;
      },
      replacePending: async () => false,
      insertUnknown: async () => undefined,
      unknownBefore: async () => [],
      deleteUnknown: async () => undefined,
      uploadCapture: async () => undefined,
      removeCaptures: async () => undefined,
    };

    const doorRepo: DoorRepo = {
      insertTrip: async (trip) => {
        if (trip.userId && openTripOf(trip.userId)) return false;
        trips.push({
          id: `t${trips.length + 1}`,
          userId: trip.userId,
          status: trip.status,
          outAt: trip.outAt,
          backAt: null,
          backBy: null,
          confidence: trip.confidence,
          imagePath: trip.imagePath,
        });
        return true;
      },
      openTripUserIds: async () => trips.filter((t) => t.userId && !t.backAt).map((t) => t.userId!),
      closeTrip: async (_s, userId, backAt, by) => {
        const trip = openTripOf(userId);
        if (!trip || trip.outAt >= backAt) return false;
        trip.backAt = backAt;
        trip.backBy = by;
        return true;
      },
      demotePendingTrip: async () => null,
      restorePendingTrip: async () => undefined,
      unknownTripsBefore: async () => [],
      deleteTrips: async () => undefined,
      listTrips: async () => trips,
      setBack: async () => false,
      deleteTrip: async () => false,
      identify: async () => false,
      courseTrips: async () => [],
    };

    // face service ปลอม: อ่านคนจากไบต์ในรูป
    const detect: FrameDeps['detect'] = async (image) => {
      const who = whoIn(image);
      return {
        width: 640,
        height: 480,
        skippedSmall: 0,
        faces: who
          ? [
              {
                bbox: [0, 0, 100, 100],
                detScore: 0.9,
                embedding: embeddingOf(who),
                pose: null,
                crop: image.toString('base64'),
              },
            ]
          : [],
      };
    };
    const frameDeps: FrameDeps = {
      detect,
      verifyCrop: async (crop) => {
        const who = whoIn(crop);
        return who ? embeddingOf(who) : null;
      },
      model: async () => 'buffalo_l',
      enrolledUserIds: async () => ['a', 'b'],
    };
    const doorDeps: DoorDeps = {
      detect,
      model: async () => 'buffalo_l',
      enrolledUserIds: async () => ['a', 'b'],
    };

    // คิวปลอมประมวลผลทันที ผลจึงเห็นได้ตั้งแต่ตอบ HTTP
    let processor: FrameProcessor | undefined;
    const queue = {
      add: async (job: FrameJob) => void (await processor!.process(job)),
      waiting: async () => 0,
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [CameraController],
      providers: [
        CameraService,
        CameraGuard,
        SetupCommands,
        FaceResults,
        DoorEntries,
        OpenTrips,
        StudentZones,
        ZoneVisits,
        { provide: ZONE_VISITS, useExisting: ZoneVisits },
        RejectedGuesses,
        LiveFaces,
        LiveStreaks,
        FrameProcessor,
        DoorProcessor,
        { provide: CAMERA_REPO, useValue: cameraRepo },
        { provide: NoticeQueue, useValue: { checkedIn: async () => {} } },
        { provide: ATTENDANCE_REPO, useValue: attendanceRepo },
        { provide: DOOR_REPO, useValue: doorRepo },
        { provide: FRAME_DEPS, useValue: frameDeps },
        { provide: DOOR_DEPS, useValue: doorDeps },
        { provide: FRAME_QUEUE, useValue: queue },
        {
          provide: APP_CONFIG,
          useValue: {
            cameraOpenBeforeMin: 0,
            boardFaceModel: 'buffalo_l',
            boardVerifyMin: 0.9,
            matchAcceptMin: 0.5,
            matchReviewMin: 0.36,
            matchLog: false,
            livenessMin: null,
            livenessStreak: 3,
            mediaTokenSecret: 'media-token-secret-for-tests-only',
            mediaServerSecret: 'media-server-secret-for-tests-only',
            mediaRtspUrl: 'rtsp://media.test:8554',
          },
        },
        { provide: CLOCK, useValue: () => now },
      ],
    }).compile();
    processor = moduleRef.get(FrameProcessor);

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('กล้องเช็คชื่อ', () => {
    it('เช็คชื่อ: เห็นก่อน 15 นาทีได้มา หลังจากนั้นได้สาย คนนอกไม่ได้แถว', async () => {
      now = at(5);
      await facesFrom(ZONE, ['a']).expect(202);
      now = at(20);
      await facesFrom(ZONE, ['b', 'x']).expect(202);

      expect(rows.get('a')?.status).toBe('present');
      expect(rows.get('b')?.status).toBe('late');
      expect([...rows.keys()].sort()).toEqual(['a', 'b']);
      expect(trips).toEqual([]);
    });

    it('เห็นคนที่ออกไปกลับมานั่งในห้อง ปิดรอบด้วยเวลาที่กล้องประตูเห็นคนเดินเข้า', async () => {
      now = at(5);
      await facesFrom(ZONE, ['a']).expect(202);
      now = at(30);
      await doorOut('a')
        .expect(201)
        .expect({ data: { trip: 'confirmed' } });

      // มีคนเดินเข้า บอร์ดถูกขอให้ไปดูโซนเดิมของคนที่ยังอยู่นอกห้อง
      now = at(40);
      await doorIn()
        .expect(201)
        .expect({ data: { trip: null } });
      expect(openTripOf('a')).toBeDefined();
      now = at(40, 30);
      const res = await facesFrom(ZONE, ['a']).expect(202);
      expect(res.body.data.visit).toEqual([]);

      expect(trips).toHaveLength(1);
      expect(trips[0]).toMatchObject({
        userId: 'a',
        outAt: at(30),
        backAt: at(40),
        backBy: 'front',
      });
      expect(rows.get('a')?.status).toBe('present');
    });

    it('มีคนเดินเข้าระหว่างที่มีคนนอกห้อง ตอบให้บอร์ดไปดูโซนของคนนั้น', async () => {
      now = at(5);
      await facesFrom(ZONE, ['a']).expect(202);
      now = at(30);
      await doorOut('a').expect(201);
      now = at(40);
      await doorIn().expect(201);

      now = at(40, 10);
      const res = await facesFrom(REST, []).expect(202);
      expect(res.body.data.visit).toEqual([ZONE]);
    });

    it('เห็นหน้าที่มุมประตูอย่างเดียวยังไม่นับว่ากลับ จนกล้องประตูเห็นคนเดินเข้า', async () => {
      now = at(5);
      await facesFrom(ZONE, ['a']).expect(202);
      now = at(30);
      await doorOut('a').expect(201);

      // มุมประตูมองทะลุออกไปนอกห้อง
      now = at(35);
      await facesFrom(REST, ['a']).expect(202);
      expect(openTripOf('a')).toBeDefined();

      now = at(35, 3);
      await doorIn().expect(201);
      now = at(35, 6);
      await facesFrom(REST, []).expect(202);
      expect(trips[0]).toMatchObject({ userId: 'a', backAt: at(35, 3), backBy: 'front' });
    });
  });

  describe('กล้องประตู', () => {
    it('จับคนออก: รู้จักได้รอบ confirmed ไม่รู้จักได้รอบ unknown ออกซ้ำไม่เปิดรอบใหม่', async () => {
      now = at(30);
      await doorOut('a')
        .expect(201)
        .expect({ data: { trip: 'confirmed' } });
      await doorOut('x')
        .expect(201)
        .expect({ data: { trip: 'unknown' } });
      now = at(31);
      await doorOut('a')
        .expect(201)
        .expect({ data: { trip: 'duplicate' } });

      expect(trips.map((t) => [t.userId, t.status, t.outAt])).toEqual([
        ['a', 'confirmed', at(30)],
        [null, 'unknown', at(30)],
      ]);
    });

    it('คนเดินเข้าไม่เปิดรอบ ไม่ปิดรอบเอง และไม่เช็คชื่อ', async () => {
      now = at(30);
      await doorOut('a').expect(201);
      now = at(40);
      await doorIn()
        .expect(201)
        .expect({ data: { trip: null } });

      expect(trips).toHaveLength(1);
      expect(openTripOf('a')).toBeDefined();
      expect(rows.size).toBe(0);
    });

    it('ส่งผลหน้าแบบกล้องเช็คชื่อไม่ได้', async () => {
      await request(server())
        .post('/camera/faces')
        .set('X-Camera-Token', 'door')
        .send({ model: 'buffalo_l', width: 640, height: 480, faces: [] })
        .expect(403);
      const session = await request(server())
        .get('/camera/session')
        .set('X-Camera-Token', 'door')
        .expect(200);
      expect(session.body.data).toMatchObject({ zones: [], restPreset: null });
    });
  });

  describe('กล้องหน้าห้อง (overview)', () => {
    it('ได้ช่องส่งวิดีโอ บอกว่าไม่เช็คชื่อ และไม่ได้โซน', async () => {
      const res = await request(server())
        .get('/camera/session')
        .set('X-Camera-Token', 'overview')
        .expect(200);
      expect(res.body.data).toMatchObject({ checkin: false, zones: [], restPreset: null });
      expect(res.body.data.stream.url).toMatch(/^rtsp:\/\/media\.test:8554\/.+\?token=/);
    });

    it('ห้องที่มีกล้องหน้าห้อง กล้องเช็คชื่อไม่ต้องส่งวิดีโอ แต่ยังเช็คชื่อและหมุนโซน', async () => {
      const res = await request(server())
        .get('/camera/session')
        .set('X-Camera-Token', 'checkin')
        .expect(200);
      expect(res.body.data).toMatchObject({ checkin: true, stream: null, restPreset: REST });
      expect(res.body.data.zones).toHaveLength(1);

      roomHasOverview = false;
      const alone = await request(server())
        .get('/camera/session')
        .set('X-Camera-Token', 'checkin')
        .expect(200);
      expect(alone.body.data.stream).not.toBeNull();
    });

    it('ส่งหน้า ภาพ คนข้ามประตู หรือรับคำสั่งตั้งโซนไม่ได้ และไม่มีผลกับเช็คชื่อหรือรอบนอกห้อง', async () => {
      const overview = (req: request.Test) => req.set('X-Camera-Token', 'overview');
      await overview(request(server()).post('/camera/faces'))
        .send({ model: 'buffalo_l', width: 640, height: 480, faces: [] })
        .expect(403);
      await overview(request(server()).post('/camera/frames'))
        .attach('image', jpegOf('a'), { filename: 'f.jpg', contentType: 'image/jpeg' })
        .expect(403);
      await overview(request(server()).post('/camera/door'))
        .field('direction', 'out')
        .attach('images', jpegOf('a'), { filename: 'o.jpg', contentType: 'image/jpeg' })
        .expect(403);
      await overview(request(server()).get(`/camera/results?frameId=${FRAME_ID}`)).expect(403);
      await overview(request(server()).get('/camera/commands')).expect(403);

      expect(rows.size).toBe(0);
      expect(trips).toEqual([]);
    });
  });

  // กรณีที่ระบบต้องปฏิเสธ หรือต้องไม่นับ ผลต้องออกมาตามนี้
  describe('กรณีที่ต้องไม่ผ่าน', () => {
    describe('กล้องเช็คชื่อ', () => {
      it('บอร์ดบอกว่าเป็น a แต่รูปครอปเป็น b: ไม่ลงว่ามา ลงเป็นรอตรวจ', async () => {
        await facesFrom(ZONE, [seen('a', 'b')]).expect(202);
        expect(rows.get('a')?.status).toBe('pending');
        expect(rows.has('b')).toBe(false);
      });

      it('หน้าคล้าย a แค่ครึ่ง ๆ (คะแนนกลาง): ไม่ลงว่ามา ลงเป็นรอตรวจ', async () => {
        const blurry = Array.from({ length: 512 }, (_, i) =>
          i === 0 ? 0.42 : i === 2 ? 0.9075 : 0,
        );
        await facesFrom(ZONE, [{ embedding: blurry, crop: 'a' }]).expect(202);
        expect(rows.get('a')?.status).toBe('pending');
      });

      it('โมเดลของบอร์ดไม่ตรงกับระบบ: 400 และไม่ลงอะไร', async () => {
        const res = await facesFrom(ZONE, ['a'], 'other_model').expect(400);
        expect(res.body.error.code).toBe('INVALID_FACES');
        expect(rows.size).toBe(0);
      });

      it('token ผิดได้ 401 · ไม่มีคาบได้ 409 · ไม่ลงอะไร', async () => {
        await request(server())
          .post('/camera/faces')
          .set('X-Camera-Token', 'wrong')
          .send({})
          .expect(401);
        hasClass = false;
        const res = await facesFrom(ZONE, ['a']).expect(409);
        expect(res.body.error.code).toBe('NO_LIVE_SESSION');
        expect(rows.size).toBe(0);
      });

      it('คนที่ออกไปกลับมา แต่รูปครอปไม่ใช่เขา: ยังไม่ปิดรอบ', async () => {
        await facesFrom(ZONE, ['a']).expect(202);
        now = at(30);
        await doorOut('a').expect(201);
        now = at(40);
        await doorIn().expect(201);
        now = at(40, 30);
        await facesFrom(ZONE, [seen('a', 'b')]).expect(202);
        expect(openTripOf('a')).toBeDefined();
      });

      it('เห็นคนอื่นในห้อง ไม่ปิดรอบของคนที่ยังอยู่นอกห้อง', async () => {
        await facesFrom(ZONE, ['a', 'b']).expect(202);
        now = at(30);
        await doorOut('a').expect(201);
        now = at(40);
        await doorIn().expect(201);
        now = at(40, 30);
        await facesFrom(ZONE, ['b']).expect(202);
        expect(openTripOf('a')).toBeDefined();
      });

      it('สองคนยืนที่ประตู แต่มีคนเดินเข้าคนเดียว: ไม่ปิดรอบให้ใครเลย', async () => {
        await facesFrom(ZONE, ['a', 'b']).expect(202);
        now = at(30);
        await doorOut('a').expect(201);
        await doorOut('b').expect(201);
        now = at(35);
        await facesFrom(REST, ['a', 'b']).expect(202);
        now = at(35, 3);
        await doorIn().expect(201);
        now = at(35, 6);
        await facesFrom(REST, []).expect(202);
        expect(openTripOf('a')).toBeDefined();
        expect(openTripOf('b')).toBeDefined();
      });

      it('คนเดินเข้านานเกิน 3 นาทีก่อนเห็นตัว: ไม่ใช้เวลาเดินเข้า ใช้เวลาที่เห็นแทน', async () => {
        await facesFrom(ZONE, ['a']).expect(202);
        now = at(30);
        await doorOut('a').expect(201);
        now = at(40);
        await doorIn().expect(201);
        now = at(43, 30);
        await facesFrom(ZONE, ['a']).expect(202);
        expect(trips[0]).toMatchObject({ userId: 'a', backAt: at(43, 30), backBy: 'front' });
      });

      it('เวลาเดินเข้าก่อนเวลาออก: ไม่ใช้เป็นเวลากลับ', async () => {
        await facesFrom(ZONE, ['a']).expect(202);
        now = at(30);
        await doorIn(at(29, 30)).expect(201);
        await doorOut('a').expect(201);
        now = at(30, 40);
        await facesFrom(ZONE, ['a']).expect(202);
        expect(trips[0]).toMatchObject({ outAt: at(30), backAt: at(30, 40) });
      });
    });

    describe('กล้องประตู', () => {
      it('คนออกโดยไม่มีรูป: ยังจดรอบไว้แต่ไม่รู้ว่าใคร', async () => {
        now = at(30);
        await request(server())
          .post('/camera/door')
          .set('X-Camera-Token', 'door')
          .field('direction', 'out')
          .expect(201)
          .expect({ data: { trip: 'unknown' } });
        expect(trips).toMatchObject([{ userId: null, status: 'unknown' }]);
      });

      it('รูปที่ไม่ใช่ JPEG หรือทิศทางผิด: 400 และไม่จดรอบ', async () => {
        await request(server())
          .post('/camera/door')
          .set('X-Camera-Token', 'door')
          .field('direction', 'out')
          .attach('images', Buffer.from('not a jpeg'), {
            filename: 'a.jpg',
            contentType: 'image/jpeg',
          })
          .expect(400);
        await request(server())
          .post('/camera/door')
          .set('X-Camera-Token', 'door')
          .field('direction', 'sideways')
          .expect(400)
          .expect((res) => expect(res.body.error.code).toBe('BAD_DIRECTION'));
        expect(trips).toEqual([]);
      });

      it('เวลาข้ามเส้นเก่าเกิน 10 นาทีหรืออยู่ในอนาคต: ไม่เชื่อ ใช้เวลาที่ได้รับ', async () => {
        now = at(30);
        const out = (who: Person, crossedAt: Date) =>
          doorOut(who).field('at', crossedAt.toISOString()).expect(201);
        await out('a', at(15));
        await out('b', at(31));
        await out('x', at(25));
        expect(trips.map((t) => [t.userId, t.outAt])).toEqual([
          ['a', at(30)],
          ['b', at(30)],
          [null, at(25)],
        ]);
      });

      it('คนเดินเข้าตอนไม่มีใครอยู่นอกห้อง: ไม่มีรอบ และไม่สั่งให้บอร์ดไปดูโซนไหน', async () => {
        await facesFrom(ZONE, ['a']).expect(202);
        now = at(40);
        await doorIn().expect(201);
        now = at(40, 10);
        const res = await facesFrom(REST, []).expect(202);
        expect(res.body.data.visit).toEqual([]);
        expect(trips).toEqual([]);
      });

      it('ไม่มีคาบ: 409 และไม่จดรอบ', async () => {
        hasClass = false;
        await doorOut('a')
          .expect(409)
          .expect((res) => expect(res.body.error.code).toBe('NO_LIVE_SESSION'));
        expect(trips).toEqual([]);
      });
    });

    describe('กล้องหน้าห้อง', () => {
      it('ไม่มีคาบ: ไม่ได้ช่องส่งวิดีโอ', async () => {
        hasClass = false;
        const res = await request(server())
          .get('/camera/session')
          .set('X-Camera-Token', 'overview')
          .expect(200);
        expect(res.body.data).toMatchObject({ session: null, stream: null, checkin: false });
      });
    });
  });
});
