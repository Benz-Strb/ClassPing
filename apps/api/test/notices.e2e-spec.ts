import type { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { RolesGuard } from '../src/auth/roles.guard.js';
import { CLOCK } from '../src/common/clock.js';
import { EnvelopeInterceptor } from '../src/common/envelope.interceptor.js';
import { HttpExceptionFilter } from '../src/common/http-exception.filter.js';
import { NoticesController } from '../src/notices/notices.controller.js';
import { NoticesRepo, type SavedNotice } from '../src/notices/notices.repo.js';
import { NoticesService } from '../src/notices/notices.service.js';

const NOW = new Date('2026-12-30T03:00:00Z');
const TOKEN = 'ExponentPushToken[abcdefghijklmnopqrstuv]';

class FakeAuth implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<{ headers: Record<string, string>; user?: unknown }>();
    req.user = { id: 'me', role: req.headers['x-role'] };
    return true;
  }
}

const saved: SavedNotice = {
  id: 'n1',
  userId: 'me',
  key: 'job:1',
  courseId: 'c1',
  createdAt: '2026-12-30T02:00:00Z',
  seen: false,
  data: { kind: 'class', code: 'CE360', change: 'cancelled', slot: { date: '2027-01-08', start: '09:00', end: '12:00', room: '593' } },
};

describe('แจ้งเตือนของนักศึกษา', () => {
  let app: INestApplication<App>;
  const repo = {
    list: vi.fn(async () => [saved]),
    hasUnseen: vi.fn(async () => true),
    markSeen: vi.fn(async () => {}),
    offTopics: vi.fn(async () => ['exam']),
    setOffTopics: vi.fn(async () => {}),
    setDevice: vi.fn(async () => {}),
    removeDevice: vi.fn(async () => {}),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [NoticesController],
      providers: [
        NoticesService,
        { provide: NoticesRepo, useValue: repo },
        { provide: CLOCK, useValue: () => NOW },
        { provide: APP_GUARD, useClass: FakeAuth },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalInterceptors(new EnvelopeInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });
  beforeEach(() => vi.clearAllMocks());
  afterAll(async () => app.close());

  const as = (method: 'get' | 'post' | 'put' | 'delete', path: string, role = 'student') =>
    request(app.getHttpServer())[method](path).set('x-role', role);

  it('รายการเป็นภาษาที่ขอ ไม่ส่งภาษามาหรือส่งมาแปลก ๆ เป็นไทย', async () => {
    const th = await as('get', '/me/notices').expect(200);
    expect(th.body.data).toEqual([
      { id: 'n1', kind: 'class', courseId: 'c1', title: 'CE360 งดเรียน', body: 'ศุกร์ 8 ม.ค. 09:00', at: '2026-12-30T02:00:00Z', seen: false },
    ]);
    const en = await as('get', '/me/notices?lang=en').expect(200);
    expect(en.body.data[0].title).toBe('CE360 class cancelled');
    for (const query of ['lang=xx', 'lang=en&lang=zh']) {
      const other = await as('get', `/me/notices?${query}`).expect(200);
      expect(other.body.data[0].title).toBe('CE360 งดเรียน');
    }
    expect(repo.list).toHaveBeenCalledWith('me');
  });

  it('ถามว่ามีเรื่องใหม่ไหม และบอกว่าเห็นถึงตอนไหนแล้ว', async () => {
    expect((await as('get', '/me/notices/unread').expect(200)).body.data).toEqual({ unread: true });
    await as('post', '/me/notices/seen').send({ until: saved.createdAt }).expect(201);
    expect(repo.markSeen).toHaveBeenCalledWith('me', new Date(saved.createdAt), NOW);
  });

  it.each([{}, { until: 'เมื่อวาน' }, { until: 5 }])('บอกว่าเห็นแล้วด้วยเวลาที่อ่านไม่ออก ได้ 400 (%j)', async (body) => {
    await as('post', '/me/notices/seen').send(body).expect(400);
    expect(repo.markSeen).not.toHaveBeenCalled();
  });

  it('ดูและเลือกเรื่องที่ไม่ให้เด้ง ซ้ำกันเก็บครั้งเดียว', async () => {
    expect((await as('get', '/me/notices/settings').expect(200)).body.data).toEqual({ off: ['exam'] });
    const res = await as('put', '/me/notices/settings').send({ off: ['leave', 'checkin', 'leave'] }).expect(200);
    expect(res.body.data).toEqual({ off: ['checkin', 'leave'] });
    expect(repo.setOffTopics).toHaveBeenCalledWith('me', ['checkin', 'leave']);
    await as('put', '/me/notices/settings').send({ off: [] }).expect(200);
    expect(repo.setOffTopics).toHaveBeenLastCalledWith('me', []);
  });

  it.each([{}, { off: 'exam' }, { off: ['absence'] }])('เลือกเรื่องที่ไม่มี ได้ 400 (%j)', async (body) => {
    await as('put', '/me/notices/settings').send(body).expect(400);
    expect(repo.setOffTopics).not.toHaveBeenCalled();
  });

  it('ลงทะเบียนเครื่องและเอาออกตอนออกจากระบบ', async () => {
    await as('put', '/me/push-device').send({ token: TOKEN, language: 'zh' }).expect(200);
    expect(repo.setDevice).toHaveBeenCalledWith('me', TOKEN, 'zh');
    await as('delete', '/me/push-device').send({ token: TOKEN }).expect(200);
    expect(repo.removeDevice).toHaveBeenCalledWith('me', TOKEN);
  });

  it.each([
    { language: 'th' }, { token: 'abc', language: 'th' }, { token: `${TOKEN} `, language: 'th' }, { token: `ExponentPushToken[${'a'.repeat(200)}]`, language: 'th' }, { token: TOKEN, language: 'fr' }, { token: TOKEN },
  ])('เครื่องที่ไม่ใช่ของ Expo หรือภาษาที่ไม่มี ได้ 400 (%j)', async (body) => {
    await as('put', '/me/push-device').send(body).expect(400);
    expect(repo.setDevice).not.toHaveBeenCalled();
  });

  it.each(['teacher', 'admin'])('%s ใช้ไม่ได้', async (role) => {
    for (const [method, path] of [['get', '/me/notices'], ['get', '/me/notices/unread'], ['post', '/me/notices/seen'], ['get', '/me/notices/settings'], ['put', '/me/notices/settings'], ['put', '/me/push-device'], ['delete', '/me/push-device']] as const) {
      await as(method, path, role).expect(403);
    }
  });
});
