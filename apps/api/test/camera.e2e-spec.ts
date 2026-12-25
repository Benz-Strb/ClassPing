import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { FaceResults } from './../src/attendance/face-results.js';
import { FRAME_QUEUE, type FrameJob } from './../src/attendance/frame-queue.js';
import { CameraController } from './../src/camera/camera.controller.js';
import { CameraGuard } from './../src/camera/camera.guard.js';
import { CAMERA_REPO, type CameraRepo, type CameraZones } from './../src/camera/camera.repo.js';
import { CameraService } from './../src/camera/camera.service.js';
import { SetupCommands } from './../src/camera/setup-commands.js';
import { ZONE_VISITS, type ZoneVisitSource } from './../src/attendance/zone-visits.js';
import { hashToken } from './../src/camera/camera-token.js';
import { DoorEntries } from './../src/door/door-entries.js';
import { DoorProcessor } from './../src/door/door.processor.js';
import { OpenTrips } from './../src/door/open-trips.js';
import { CLOCK } from './../src/common/clock.js';
import { configureApp } from './../src/app.setup.js';
import { APP_CONFIG } from './../src/config/config.js';

// guard + multer จริง ส่วนฐานข้อมูลและคิวเป็นของปลอม
describe('กล้องหน้าห้อง (e2e)', () => {
  let app: INestApplication<App>;
  let added: FrameJob[];
  let outs: Buffer[][];
  let touched: string[];
  let overviewRoom: boolean;
  let zones: CameraZones;
  let faceResults: FaceResults;
  let setupCommands: SetupCommands;

  const jpeg = Buffer.alloc(500, 1);
  jpeg.set([0xff, 0xd8, 0xff]);

  beforeEach(async () => {
    added = [];
    outs = [];
    touched = [];
    overviewRoom = false;
    zones = { restPreset: null, zones: [] };
    const repo: CameraRepo = {
      findByTokenHash: async (hash) =>
        hash === hashToken('good')
          ? { id: 'cam1', roomId: 'r1', kind: 'front' }
          : hash === hashToken('overview')
            ? { id: 'cam3', roomId: 'r1', kind: 'overview' }
            : hash === hashToken('door')
              ? { id: 'cam2', roomId: 'r1', kind: 'door' }
              : null,
      findById: async () => null,
      touch: async (id) => void touched.push(id),
      roomHasOverview: async () => overviewRoom,
      liveSession: async () => ({
        id: 's1',
        courseCode: 'CS101',
        courseName: 'ทดสอบ',
        startsAt: new Date('2026-10-22T02:00:00Z'),
        endsAt: new Date('2026-10-22T05:00:00Z'),
      }),
      zones: async () => zones,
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
    const moduleRef = await Test.createTestingModule({
      controllers: [CameraController],
      providers: [
        CameraService,
        CameraGuard,
        SetupCommands,
        DoorEntries,
        FaceResults,
        { provide: ZONE_VISITS, useValue: { due: async () => [], requestFromEntry: () => undefined } satisfies ZoneVisitSource },
        { provide: OpenTrips, useValue: { list: async () => [] } },
        {
          provide: DoorProcessor,
          useValue: {
            handleOut: async (_s: string, images: Buffer[]) => {
              outs.push(images);
              return 'confirmed';
            },
          },
        },
        { provide: CAMERA_REPO, useValue: repo },
        {
          provide: FRAME_QUEUE,
          useValue: { add: async (job: FrameJob) => void added.push(job), waiting: async () => 0 },
        },
        { provide: APP_CONFIG, useValue: { cameraOpenBeforeMin: 0, boardFaceModel: 'buffalo_l' } },
        { provide: CLOCK, useValue: () => new Date('2026-10-22T02:05:00Z') },
      ],
    }).compile();
    faceResults = moduleRef.get(FaceResults);
    setupCommands = moduleRef.get(SetupCommands);
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('ไม่มี token ได้ 401 และไม่รับภาพ', async () => {
    await request(app.getHttpServer())
      .post('/camera/frames')
      .attach('image', jpeg, { filename: 'f.jpg', contentType: 'image/jpeg' })
      .expect(401)
      .expect({ error: { code: 'BAD_CAMERA_TOKEN', message: 'token กล้องไม่ถูกต้อง' } });
    expect(added).toEqual([]);
  });

  it('GET /camera/session ได้คาบของห้อง', async () => {
    const res = await request(app.getHttpServer())
      .get('/camera/session')
      .set('X-Camera-Token', 'good')
      .expect(200);
    expect(res.body.data.session.id).toBe('s1');
    expect(res.body.data.fps).toBe(1);
  });

  it('GET /camera/session ของบอร์ดที่ตั้งโซนแล้ว ได้โซน preset พัก และเวลาเลิกหมุน', async () => {
    const before = await request(app.getHttpServer())
      .get('/camera/session')
      .set('X-Camera-Token', 'good')
      .expect(200);
    expect(before.body.data).toMatchObject({ zones: [], restPreset: null, checkinUntil: null });

    zones = {
      restPreset: '9',
      zones: [
        {
          name: 'ซ้าย',
          widePreset: '1',
          zooms: [{ name: 'หลัง', preset: '2', rect: { x1: 0, y1: 0, x2: 0.5, y2: 0.5 } }],
        },
      ],
    };
    const res = await request(app.getHttpServer())
      .get('/camera/session')
      .set('X-Camera-Token', 'good')
      .expect(200);
    expect(res.body.data).toMatchObject({
      zones: zones.zones,
      restPreset: '9',
      checkinUntil: '2026-10-22T02:30:00.000Z',
    });
    const door = await request(app.getHttpServer())
      .get('/camera/session')
      .set('X-Camera-Token', 'door')
      .expect(200);
    expect(door.body.data).toMatchObject({ zones: [], restPreset: null, checkinUntil: null });
  });

  it('overview_rejected_on_frames_and_faces: กล้องภาพรวมได้ 403 ทั้งสองทาง', async () => {
    await request(app.getHttpServer())
      .post('/camera/frames')
      .set('X-Camera-Token', 'overview')
      .attach('image', jpeg, { filename: 'f.jpg', contentType: 'image/jpeg' })
      .expect(403);
    await request(app.getHttpServer())
      .post('/camera/faces')
      .set('X-Camera-Token', 'overview')
      .send({})
      .expect(403);
    expect(added).toEqual([]);
  });

  it('GET /camera/session ของกล้องภาพรวมบอกว่าไม่เช็คชื่อ', async () => {
    overviewRoom = true;
    const res = await request(app.getHttpServer())
      .get('/camera/session')
      .set('X-Camera-Token', 'overview')
      .expect(200);
    expect(res.body.data).toMatchObject({ checkin: false });
    const front = await request(app.getHttpServer())
      .get('/camera/session')
      .set('X-Camera-Token', 'good')
      .expect(200);
    expect(front.body.data).toMatchObject({ checkin: true });
  });

  it('ไฟล์ที่ไม่ใช่รูปได้ 400', async () => {
    await request(app.getHttpServer())
      .post('/camera/frames')
      .set('X-Camera-Token', 'good')
      .attach('image', Buffer.from('not an image'), {
        filename: 'f.jpg',
        contentType: 'image/jpeg',
      })
      .expect(400);
    expect(added).toEqual([]);
  });

  it('ภาพปกติได้ 202 และเข้าคิว', async () => {
    await request(app.getHttpServer())
      .post('/camera/frames')
      .set('X-Camera-Token', 'good')
      .attach('image', jpeg, { filename: 'f.jpg', contentType: 'image/jpeg' })
      .expect(202)
      .expect({ data: { queued: true } });
    expect(added).toHaveLength(1);
    expect(added[0].receivedAt).toBe('2026-10-22T02:05:00.000Z');
  });

  describe('POST /camera/faces', () => {
    const post = () => request(app.getHttpServer()).post('/camera/faces');
    const embedding = Array.from({ length: 512 }, (_, i) => (i === 0 ? 1 : 0));
    const crop = Buffer.alloc(30_000, 1);
    crop.set([0xff, 0xd8, 0xff]);
    const facesBody = (count: number) => ({
      capturedAt: '2026-10-22T02:05:00Z',
      model: 'buffalo_l',
      width: 1920,
      height: 1080,
      skippedSmall: 0,
      faces: Array.from({ length: count }, () => ({
        bbox: [10, 10, 200, 200],
        detScore: 0.9,
        embedding,
        liveness: 0.8,
        crop: crop.toString('base64'),
      })),
    });

    it('40 หน้า (ราว 1.5 MB) ได้ 202 และเข้าคิวพร้อม result', async () => {
      const payload = facesBody(40);
      expect(JSON.stringify(payload).length).toBeGreaterThan(1_400_000);
      await post()
        .set('X-Camera-Token', 'good')
        .send(payload)
        .expect(202)
        .expect({ data: { queued: true } });
      expect(added).toHaveLength(1);
      const job = added[0];
      expect('result' in job && job.result.faces).toHaveLength(40);
      expect(job.receivedAt).toBe('2026-10-22T02:05:00.000Z');
      expect(touched).toEqual(['cam1']);
    });

    it('token ผิดได้ 401', async () => {
      await post()
        .set('X-Camera-Token', 'wrong')
        .send(facesBody(1))
        .expect(401)
        .expect({ error: { code: 'BAD_CAMERA_TOKEN', message: 'token กล้องไม่ถูกต้อง' } });
      expect(added).toEqual([]);
    });

    it('body 2.5 MB ได้ 413', async () => {
      await post()
        .set('X-Camera-Token', 'good')
        .send({ ...facesBody(1), padding: 'x'.repeat(2.5 * 1024 * 1024) })
        .expect(413)
        .expect((res) => expect(res.body.error.code).toBe('BODY_TOO_LARGE'));
      expect(added).toEqual([]);
    });

    it('กล้องประตูได้ 403 และ body ผิดได้ 400', async () => {
      await post().set('X-Camera-Token', 'door').send(facesBody(1)).expect(403);
      await post()
        .set('X-Camera-Token', 'good')
        .send({ ...facesBody(1), model: 'x' })
        .expect(400)
        .expect((res) => expect(res.body.error.code).toBe('INVALID_FACES'));
      expect(added).toEqual([]);
    });
  });

  describe('ผลรายหน้า (บอร์ดหมุนโซน)', () => {
    const FRAME_ID = '0b6f3c1e-9a43-4d4e-8f0a-2c5d7e9b1a34';
    const get = (frameId: string) =>
      request(app.getHttpServer()).get(`/camera/results?frameId=${frameId}`);

    it('POST /camera/faces ที่มี frameId ตอบ visit ด้วย', async () => {
      await request(app.getHttpServer())
        .post('/camera/faces')
        .set('X-Camera-Token', 'good')
        .send({ model: 'buffalo_l', width: 640, height: 480, faces: [], frameId: FRAME_ID })
        .expect(202)
        .expect({ data: { queued: true, visit: [] } });
      expect(added[0]).toMatchObject({ frameId: FRAME_ID });
    });

    it('GET /camera/results ก่อนประมวลผลได้ null แล้วได้ผลหลังเก็บ', async () => {
      await get(FRAME_ID)
        .set('X-Camera-Token', 'good')
        .expect(200)
        .expect({ data: { results: null, visit: [] } });
      faceResults.put('cam1', FRAME_ID, [
        { kind: 'unknown', settled: false, liveness: 'unchecked' },
      ]);
      await get(FRAME_ID)
        .set('X-Camera-Token', 'good')
        .expect(200)
        .expect({
          data: {
            results: [{ kind: 'unknown', settled: false, liveness: 'unchecked' }],
            visit: [],
          },
        });
    });

    it('frameId ของกล้องอื่นได้ null', async () => {
      faceResults.put('cam9', FRAME_ID, [{ kind: 'match', settled: true, liveness: 'live' }]);
      await get(FRAME_ID)
        .set('X-Camera-Token', 'good')
        .expect(200)
        .expect({ data: { results: null, visit: [] } });
    });

    it('ไม่มี token 401 · กล้องประตู/ภาพรวม 403 · frameId ผิด 400', async () => {
      await get(FRAME_ID).expect(401);
      await get(FRAME_ID).set('X-Camera-Token', 'door').expect(403);
      await get(FRAME_ID).set('X-Camera-Token', 'overview').expect(403);
      await get('abc')
        .set('X-Camera-Token', 'good')
        .expect(400)
        .expect((res) => expect(res.body.error.code).toBe('INVALID_FRAME_ID'));
      await request(app.getHttpServer())
        .get('/camera/results')
        .set('X-Camera-Token', 'good')
        .expect(400);
    });
  });

  describe('POST /camera/door', () => {
    const post = () => request(app.getHttpServer()).post('/camera/door');

    it('token ผิดได้ 401', async () => {
      await post()
        .set('X-Camera-Token', 'wrong')
        .field('direction', 'out')
        .expect(401)
        .expect({ error: { code: 'BAD_CAMERA_TOKEN', message: 'token กล้องไม่ถูกต้อง' } });
      expect(outs).toEqual([]);
    });

    it('กล้องหน้าห้องได้ 403', async () => {
      await post().set('X-Camera-Token', 'good').field('direction', 'out').expect(403);
    });

    it('ออกพร้อมรูป ได้ 201 และส่งรูปให้ processor', async () => {
      await post()
        .set('X-Camera-Token', 'door')
        .field('direction', 'out')
        .attach('images', jpeg, { filename: 'a.jpg', contentType: 'image/jpeg' })
        .attach('images', jpeg, { filename: 'b.jpg', contentType: 'image/jpeg' })
        .expect(201)
        .expect({ data: { trip: 'confirmed' } });
      expect(outs).toHaveLength(1);
      expect(outs[0]).toHaveLength(2);
    });

    it('เข้าได้ 201 trip null', async () => {
      await post()
        .set('X-Camera-Token', 'door')
        .field('direction', 'in')
        .expect(201)
        .expect({ data: { trip: null } });
      expect(outs).toEqual([]);
    });

    it('ไม่มี direction ได้ 400', async () => {
      await post().set('X-Camera-Token', 'door').attach('images', jpeg, 'a.jpg').expect(400);
      await post().set('X-Camera-Token', 'door').send({}).expect(400);
    });

    it('เกิน 3 รูป หรือรูปเกิน 1 MB ได้ error และไม่เข้า processor', async () => {
      let req = post().set('X-Camera-Token', 'door').field('direction', 'out');
      for (let i = 0; i < 4; i++) req = req.attach('images', jpeg, `${i}.jpg`);
      await req.expect(400);

      const big = Buffer.alloc(1024 * 1024 + 1, 1);
      big.set([0xff, 0xd8, 0xff]);
      await post()
        .set('X-Camera-Token', 'door')
        .field('direction', 'out')
        .attach('images', big, { filename: 'big.jpg', contentType: 'image/jpeg' })
        .expect(413)
        .expect((res) => expect(res.body.error.code).toBe('IMAGE_TOO_LARGE'));
      expect(outs).toEqual([]);
    });
  });

  describe('ช่องทางคำสั่งตั้งโซน /camera/commands', () => {
    const poll = (token = 'good') =>
      request(app.getHttpServer()).get('/camera/commands').set('X-Camera-Token', token);
    const result = (id: string) =>
      request(app.getHttpServer()).post(`/camera/commands/${id}`).set('X-Camera-Token', 'good');

    it('ไม่มี token ได้ 401 · กล้องประตู/ภาพรวมได้ 403', async () => {
      await request(app.getHttpServer()).get('/camera/commands').expect(401);
      for (const token of ['door', 'overview']) {
        await poll(token)
          .expect(403)
          .expect((res) => expect(res.body.error.code).toBe('NOT_FRONT_CAMERA'));
        await request(app.getHttpServer())
          .post('/camera/commands/x')
          .set('X-Camera-Token', token)
          .send({ ok: true })
          .expect(403);
      }
    });

    it('ไม่มีงานได้ setup false รายการว่าง', async () => {
      await poll()
        .expect(200)
        .expect({ data: { setup: false, commands: [] } });
    });

    it('ถาม preset แล้วตอบเป็น JSON · ถ่ายภาพแล้วส่ง JPEG แบบ multipart', async () => {
      const { commandId } = setupCommands.startSetup('cam1');
      const shot = setupCommands.enqueue('cam1', 'snapshot', '3', false);
      const res = await poll().expect(200);
      expect(res.body.data).toEqual({
        setup: true,
        commands: [
          { id: commandId, type: 'presets' },
          { id: shot.id, type: 'snapshot', preset: '3' },
        ],
      });
      await poll().expect({ data: { setup: true, commands: [] } });

      await result(commandId)
        .send({ ok: true, presets: [{ token: '3', name: 'หลังห้อง' }] })
        .expect(200)
        .expect({ data: { ok: true } });
      expect(setupCommands.presets('cam1').presets).toEqual([{ token: '3', name: 'หลังห้อง' }]);

      await result(shot.id)
        .attach('image', jpeg, { filename: 's.jpg', contentType: 'image/jpeg' })
        .expect(200);
      expect(setupCommands.snapshot('cam1', '3')).toEqual(jpeg);
      await result(shot.id)
        .attach('image', jpeg, { filename: 's.jpg', contentType: 'image/jpeg' })
        .expect(409)
        .expect((r) => expect(r.body.error.code).toBe('COMMAND_DONE'));
    });

    it('ภาพนิ่งเกิน 2 MB ได้ 413 · ไม่ใช่ JPEG ได้ 400 · ไม่เก็บภาพ', async () => {
      const shot = setupCommands.enqueue('cam1', 'snapshot', '3', false);
      const big = Buffer.alloc(2 * 1024 * 1024 + 1, 1);
      big.set([0xff, 0xd8, 0xff]);
      await result(shot.id)
        .attach('image', big, { filename: 'big.jpg', contentType: 'image/jpeg' })
        .expect(413)
        .expect((r) => expect(r.body.error.code).toBe('IMAGE_TOO_LARGE'));
      await result(shot.id)
        .attach('image', Buffer.from('not a jpeg'), {
          filename: 'x.jpg',
          contentType: 'image/jpeg',
        })
        .expect(400)
        .expect((r) => expect(r.body.error.code).toBe('UNSUPPORTED_IMAGE'));
      expect(setupCommands.snapshot('cam1', '3')).toBeNull();
    });

    it('id ที่ไม่มีได้ 404 · ผลผิดรูปแบบได้ 400', async () => {
      await result('nope')
        .send({ ok: true })
        .expect(404)
        .expect((r) => expect(r.body.error.code).toBe('COMMAND_NOT_FOUND'));
      const goto = setupCommands.enqueue('cam1', 'goto', '1', false);
      await result(goto.id)
        .send({ ok: 'yes' })
        .expect(400)
        .expect((r) => expect(r.body.error.code).toBe('BAD_RESULT'));
      await result(goto.id).send({ ok: false, error: 'กล้องไม่ตอบ' }).expect(200);
      expect(setupCommands.list('cam1')[0]).toMatchObject({
        status: 'error',
        error: 'กล้องไม่ตอบ',
      });
    });
  });
});
