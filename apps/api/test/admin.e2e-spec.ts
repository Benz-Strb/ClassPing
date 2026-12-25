import type { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { RolesGuard } from '../src/auth/roles.guard.js';
import { AdminController } from '../src/admin/admin.controller.js';
import { AdminService } from '../src/admin/admin.service.js';
import { CameraSetupController } from '../src/admin/camera-setup.controller.js';
import { CameraSetupService } from '../src/admin/camera-setup.service.js';
import { HttpExceptionFilter } from '../src/common/http-exception.filter.js';
import { EnvelopeInterceptor } from '../src/common/envelope.interceptor.js';

class FakeAuth implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string>; user?: unknown }>();
    if (req.headers['x-role']) req.user = { id: 'user', role: req.headers['x-role'] };
    return true;
  }
}

describe('Admin HTTP RBAC', () => {
  let app: INestApplication<App>;
  const admin = {
    listUsers: vi.fn(async () => []),
    listRooms: vi.fn(async () => []),
    listCameras: vi.fn(async () => []),
    listVideoViews: vi.fn(async () => []),
    createRoom: vi.fn(),
    changeRole: vi.fn(),
  };
  const cameraSetup = {
    zones: vi.fn(async () => ({ restPreset: null, zones: [] })),
    saveZones: vi.fn(async () => ({ restPreset: null, zones: [] })),
    startSetup: vi.fn(async () => ({ setupUntil: 'x', commandId: 'c' })),
    presets: vi.fn(async () => ({ presets: null, reportedAt: null })),
    commands: vi.fn(async () => []),
    goto: vi.fn(async () => ({ id: 'c' })),
    snapshot: vi.fn(async () => ({ id: 'c' })),
    snapshotImage: vi.fn(async () => Buffer.from([0xff, 0xd8, 0xff])),
  };
  const routes = [
    ['get', '/admin/users'],
    ['get', '/admin/rooms'],
    ['post', '/admin/rooms'],
    ['get', '/admin/cameras'],
    ['get', '/admin/video-views'],
    ['patch', '/admin/users/user/role'],
    ['get', '/admin/cameras/cam/zones'],
    ['put', '/admin/cameras/cam/zones'],
    ['post', '/admin/cameras/cam/setup'],
    ['get', '/admin/cameras/cam/presets'],
    ['get', '/admin/cameras/cam/commands'],
    ['post', '/admin/cameras/cam/goto'],
    ['post', '/admin/cameras/cam/snapshot'],
    ['get', '/admin/cameras/cam/snapshot?preset=1'],
  ] as [string, string][];
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AdminController, CameraSetupController],
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: CameraSetupService, useValue: cameraSetup },
        { provide: APP_GUARD, useClass: FakeAuth },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalInterceptors(new EnvelopeInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => vi.clearAllMocks());
  for (const role of ['student', 'teacher', '']) {
    it(`blocks every admin route for ${role || 'missing user'} before service invocation`, async () => {
      for (const [method, path] of routes) {
        const agent = request(app.getHttpServer());
        const response = await agent[method as 'post'](path).set('x-role', role).send({});
        expect(response.status, `${method} ${path}`).toBe(403);
        expect(response.body.error.code).toBe('FORBIDDEN');
      }
      for (const fn of [
        ...Object.values(admin),
        ...Object.values(cameraSetup),
      ])
        expect(fn).not.toHaveBeenCalled();
    });
  }
  it('lists users, rooms and cameras for an admin', async () => {
    const server = app.getHttpServer();
    for (const path of ['users', 'rooms', 'cameras']) {
      await request(server).get(`/admin/${path}`).set('x-role', 'admin').expect(200, { data: [] });
    }
    expect(admin.listUsers).toHaveBeenCalledOnce();
    expect(admin.listRooms).toHaveBeenCalledOnce();
    expect(admin.listCameras).toHaveBeenCalledOnce();
  });

  it('dispatches role changes and room creation for an admin', async () => {
    const server = app.getHttpServer();
    const role = { role: 'teacher' };
    const room = { name: 'ห้อง 101' };
    await request(server).patch('/admin/users/user/role').set('x-role', 'admin').send(role).expect(200);
    await request(server).post('/admin/rooms').set('x-role', 'admin').send(room).expect(201);
    expect(admin.changeRole).toHaveBeenCalledExactlyOnceWith('user', role);
    expect(admin.createRoom).toHaveBeenCalledExactlyOnceWith(room);
  });

  it('allows admin and dispatches writes to the intended handler', async () => {
    await request(app.getHttpServer())
      .get('/admin/video-views?from=2026-11-01&to=2026-11-02')
      .set('x-role', 'admin')
      .expect(200);
    expect(admin.listVideoViews).toHaveBeenCalledWith({ from: '2026-11-01', to: '2026-11-02' });
  });
  it('ออก token หรือเปลี่ยนชนิดกล้องผ่าน API ไม่ได้ (ทำที่เครื่องด้วยสคริปต์)', async () => {
    for (const path of ['token', 'convert-to-overview']) {
      await request(app.getHttpServer())
        .post(`/admin/cameras/room/${path}`)
        .set('x-role', 'admin')
        .expect(404);
    }
  });
  it('แอดมินตั้งโซนได้ ส่งพารามิเตอร์ไป service ถูกตัว', async () => {
    const zones = { restPreset: '9', zones: [] };
    await request(app.getHttpServer())
      .put('/admin/cameras/cam/zones')
      .set('x-role', 'admin')
      .send(zones)
      .expect(200);
    expect(cameraSetup.saveZones).toHaveBeenCalledWith('cam', zones);
    await request(app.getHttpServer())
      .post('/admin/cameras/cam/setup')
      .set('x-role', 'admin')
      .expect(200)
      .expect({ data: { setupUntil: 'x', commandId: 'c' } });
    await request(app.getHttpServer())
      .post('/admin/cameras/cam/goto')
      .set('x-role', 'admin')
      .send({ preset: '1', force: true })
      .expect(202);
    expect(cameraSetup.goto).toHaveBeenCalledWith('cam', { preset: '1', force: true });
    await request(app.getHttpServer())
      .post('/admin/cameras/cam/snapshot')
      .set('x-role', 'admin')
      .send({ preset: '1' })
      .expect(202);
    const image = await request(app.getHttpServer())
      .get('/admin/cameras/cam/snapshot?preset=1')
      .set('x-role', 'admin')
      .expect(200)
      .expect('Content-Type', 'image/jpeg')
      .expect('Cache-Control', 'private, no-store');
    expect(cameraSetup.snapshotImage).toHaveBeenCalledWith('cam', '1');
    expect(Buffer.from(image.body as Buffer)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });
});
