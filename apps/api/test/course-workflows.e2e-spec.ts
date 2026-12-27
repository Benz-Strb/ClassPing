import type { CanActivate, ExecutionContext, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { RolesGuard } from '../src/auth/roles.guard.js';
import { CLOCK } from '../src/common/clock.js';
import { EnvelopeInterceptor } from '../src/common/envelope.interceptor.js';
import { HttpExceptionFilter } from '../src/common/http-exception.filter.js';
import { CoursesController } from '../src/courses/courses.controller.js';
import { CoursesService } from '../src/courses/courses.service.js';
import { RosterService } from '../src/courses/roster.service.js';
import { ExamsController } from '../src/exams/exams.controller.js';
import { ExamsService } from '../src/exams/exams.service.js';
import { LiveController } from '../src/media/live.controller.js';
import { LiveService } from '../src/media/live.service.js';
import { RecordingController } from '../src/media/recording.controller.js';
import { RecordingService } from '../src/media/recording.service.js';
import { RoomsController } from '../src/rooms/rooms.controller.js';
import { RoomsRepo } from '../src/rooms/rooms.repo.js';
import { SchedulesController } from '../src/schedules/schedules.controller.js';
import { SchedulesService } from '../src/schedules/schedules.service.js';
import { AutoEnrollService } from '../src/timetables/auto-enroll.service.js';
import { SessionsController } from '../src/sessions/sessions.controller.js';
import { SessionsService } from '../src/sessions/sessions.service.js';
import { StudentStudiesController } from '../src/sessions/student-studies.controller.js';
import { StudentStudiesService } from '../src/sessions/student-studies.service.js';
import { TimetablesController } from '../src/timetables/timetables.controller.js';
import { TimetablesService } from '../src/timetables/timetables.service.js';
import { EnrollmentController } from '../src/enrollment/enrollment.controller.js';
import { EnrollmentService } from '../src/enrollment/enrollment.service.js';
import { MeController } from '../src/users/me.controller.js';

class FakeAuth implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<{ headers: Record<string, string>; user?: unknown }>();
    if (req.headers['x-role']) req.user = { id: req.headers['x-user'] ?? 'user', role: req.headers['x-role'] };
    return true;
  }
}

const result = { id: 'result' };
const course = 'course-1';
const schedule = 'schedule-1';
const session = 'session-1';
const exam = 'exam-1';
const code = '66000001';
const date = '2026-12-11';
const to = '2026-12-12';
const dates = `from=${date}&to=${to}`;
const body = { name: 'วิชาทดสอบ' };
const staff = ['teacher', 'admin'] as const;
const students = ['student'] as const;
type Role = (typeof staff)[number] | (typeof students)[number];
type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
type Service = (typeof modules)[number][1] | typeof AutoEnrollService;
type Route = {
  method: Method;
  path: string;
  service: Service;
  handler: string;
  args?: unknown[];
  roles?: readonly Role[];
  omitUser?: boolean;
  body?: object;
  upload?: boolean;
  response?: object;
  status?: number;
};

const modules = [
  [CoursesController, CoursesService],
  [CoursesController, RosterService],
  [SchedulesController, SchedulesService],
  [ExamsController, ExamsService],
  [LiveController, LiveService],
  [RecordingController, RecordingService],
  [RoomsController, RoomsRepo],
  [SessionsController, SessionsService],
  [StudentStudiesController, StudentStudiesService],
  [TimetablesController, TimetablesService],
  [EnrollmentController, EnrollmentService],
] as const;

const routes: Route[] = [
  { method: 'get', path: '/courses', service: CoursesService, handler: 'listFor' },
  { method: 'post', path: '/courses', service: CoursesService, handler: 'create', body },
  { method: 'get', path: `/courses/${course}`, service: CoursesService, handler: 'getOwned', args: [course] },
  { method: 'patch', path: `/courses/${course}`, service: CoursesService, handler: 'update', args: [course], body },
  { method: 'delete', path: `/courses/${course}`, service: CoursesService, handler: 'remove', args: [course], response: { removed: course } },
  { method: 'get', path: `/courses/${course}/rules`, service: CoursesService, handler: 'getRules', args: [course] },
  { method: 'put', path: `/courses/${course}/rules`, service: CoursesService, handler: 'setRules', args: [course], body },
  { method: 'get', path: `/courses/${course}/students`, service: RosterService, handler: 'list', args: [course] },
  { method: 'post', path: `/courses/${course}/students`, service: RosterService, handler: 'add', args: [course], body },
  { method: 'delete', path: `/courses/${course}/students/${code}`, service: RosterService, handler: 'remove', args: [course, code], response: { removed: code } },
  { method: 'get', path: `/courses/${course}/schedules`, service: SchedulesService, handler: 'list', args: [course] },
  { method: 'post', path: `/courses/${course}/schedules`, service: SchedulesService, handler: 'create', args: [course], body },
  { method: 'patch', path: `/schedules/${schedule}`, service: SchedulesService, handler: 'update', args: [schedule], body },
  { method: 'delete', path: `/schedules/${schedule}`, service: SchedulesService, handler: 'remove', args: [schedule], response: { removed: schedule } },
  { method: 'get', path: `/courses/${course}/overrides?${dates}`, service: SchedulesService, handler: 'listOverrides', args: [course, date, to] },
  { method: 'put', path: `/schedules/${schedule}/overrides/${date}`, service: SchedulesService, handler: 'setOverride', args: [schedule, date], body },
  { method: 'delete', path: `/schedules/${schedule}/overrides/${date}`, service: SchedulesService, handler: 'clearOverride', args: [schedule, date], response: { removed: date } },
  { method: 'post', path: `/courses/${course}/exams`, service: ExamsService, handler: 'create', args: [course], body },
  { method: 'patch', path: `/exams/${exam}`, service: ExamsService, handler: 'update', args: [exam], body },
  { method: 'delete', path: `/exams/${exam}`, service: ExamsService, handler: 'remove', args: [exam], response: { removed: exam } },
  { method: 'get', path: `/sessions/${session}/live/faces`, service: LiveService, handler: 'faces', args: [session] },
  { method: 'get', path: `/sessions/${session}/recording?camera=door`, service: RecordingService, handler: 'list', args: [session, 'door'] },
  { method: 'post', path: `/sessions/${session}/recording/link`, service: RecordingService, handler: 'link', args: [session], body, status: 200 },
  { method: 'get', path: '/rooms', service: RoomsRepo, handler: 'list', omitUser: true },
  { method: 'get', path: `/courses/${course}/sessions?${dates}`, service: SessionsService, handler: 'listForCourse', args: [course, date, to] },
  { method: 'get', path: '/me/studies', service: StudentStudiesService, handler: 'get', roles: students },
  { method: 'get', path: '/me/timetable', service: TimetablesService, handler: 'saved', roles: students },
  { method: 'put', path: '/me/timetable', service: TimetablesService, handler: 'save', roles: students, body },
  { method: 'post', path: '/me/timetable/preview', service: TimetablesService, handler: 'preview', roles: students, upload: true },
  { method: 'post', path: '/me/timetable/verify-owner', service: TimetablesService, handler: 'verifyOwner', roles: students, body },
  { method: 'post', path: '/me/timetable/enroll', service: TimetablesService, handler: 'enroll', roles: students, body },
  { method: 'post', path: `/courses/${course}/timetable/preview`, service: TimetablesService, handler: 'preview', args: [course], upload: true },
  { method: 'post', path: `/courses/${course}/timetable/import`, service: TimetablesService, handler: 'importCourse', args: [course], body },
  { method: 'post', path: '/me/consent', service: EnrollmentService, handler: 'consent', roles: [...staff, ...students], status: 200 },
  { method: 'get', path: '/me/face', service: EnrollmentService, handler: 'status', roles: [...staff, ...students] },
];

describe('Course, timetable, and profile HTTP routes', () => {
  let app: INestApplication<App>;
  const handlers = new Map<Service, Record<string, ReturnType<typeof vi.fn>>>();
  const document = Buffer.from('timetable');
  const filename = 'ตารางเรียน.pdf';
  let now = new Date(date);

  beforeAll(async () => {
    for (const route of routes) {
      const service = handlers.get(route.service) ?? {};
      service[route.handler] = vi.fn(async () => result);
      handlers.set(route.service, service);
    }

    handlers.set(AutoEnrollService, { pullStudents: vi.fn(async () => 0) });

    const testModule = await Test.createTestingModule({
      controllers: [...new Set(modules.map(([controller]) => controller)), MeController],
      providers: [
        ...[...handlers].map(([provide, useValue]) => ({ provide, useValue })),
        { provide: CLOCK, useValue: () => now },
        { provide: APP_GUARD, useClass: FakeAuth },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();

    app = testModule.createNestApplication();
    app.useGlobalInterceptors(new EnvelopeInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  beforeEach(() => vi.clearAllMocks());
  afterAll(async () => app?.close());

  describe.each(routes)('$method $path', (route) => {
    const roles = route.roles ?? staff;
    const forbidden = [...staff, ...students].filter((role) => !roles.includes(role));

    it.each(roles)('dispatches for %s', async (role) => {
      const req = request(app.getHttpServer())[route.method](route.path).set('x-role', role);
      const args: unknown[] = route.omitUser ? [] : [{ id: 'user', role }];
      if (route.upload) {
        req.attach('document', document, { filename, contentType: 'application/pdf' });
        args.push(expect.objectContaining({ originalname: filename, buffer: document, mimetype: 'application/pdf' }));
      }
      args.push(...(route.args ?? []));
      if (route.body) {
        req.send(route.body);
        args.push(route.body);
      }

      await req.expect(route.status ?? (route.method === 'post' ? 201 : 200))
        .expect({ data: route.response ?? result });
      expect(handlers.get(route.service)?.[route.handler]).toHaveBeenCalledExactlyOnceWith(...args);
    });

    for (const role of forbidden) {
      it(`rejects ${role} before dispatch`, async () => {
        await request(app.getHttpServer())[route.method](route.path).set('x-role', role).expect(403);
        expect(handlers.get(route.service)?.[route.handler]).not.toHaveBeenCalled();
      });
    }
  });

  it.each([
    ['post', `/courses/${course}/schedules`],
    ['patch', `/schedules/${schedule}`],
  ] as const)('%s %s ดึงนักศึกษาที่ตารางตรงกับคาบนั้นเข้าวิชา', async (method, path) => {
    handlers.get(SchedulesService)?.[method === 'post' ? 'create' : 'update'].mockResolvedValueOnce({ id: schedule, courseId: course });
    await request(app.getHttpServer())[method](path).set('x-role', 'teacher').send(body)
      .expect(method === 'post' ? 201 : 200, { data: { id: schedule, courseId: course } });
    expect(handlers.get(AutoEnrollService)?.pullStudents).toHaveBeenCalledExactlyOnceWith([course]);
  });

  it('แก้รหัสหรือกลุ่มของวิชาแล้ว ดึงนักศึกษาที่ตารางตรงกันเข้าวิชา', async () => {
    handlers.get(CoursesService)?.update.mockResolvedValueOnce({ id: course, section: '511' });
    await request(app.getHttpServer()).patch(`/courses/${course}`).set('x-role', 'teacher').send({ section: '511' })
      .expect(200, { data: { id: course, section: '511' } });
    expect(handlers.get(AutoEnrollService)?.pullStudents).toHaveBeenCalledExactlyOnceWith([course]);
  });

  it.each(['student', 'teacher', 'admin'])('GET /me returns the active %s profile', async (role) => {
    await request(app.getHttpServer()).get('/me').set('x-role', role)
      .expect(200, { data: { id: 'user', role } });
  });

  it('rejects a timetable document above 10 MB', async () => {
    await request(app.getHttpServer()).post('/me/timetable/preview').set('x-role', 'student')
      .attach('document', Buffer.alloc(10 * 1024 * 1024 + 1), filename).expect(413)
      .expect(({ body }) => expect(body.error.code).toBe('DOCUMENT_SIZE'));
    expect(handlers.get(TimetablesService)?.preview).not.toHaveBeenCalled();
  });

  it('limits OCR previews per user and resets after one minute', async () => {
    const preview = (user: string) => request(app.getHttpServer())
      .post('/me/timetable/preview').set('x-role', 'student').set('x-user', user)
      .attach('document', document, filename);

    for (let attempt = 0; attempt < 10; attempt += 1) {
      await preview('limited-user').expect(201);
    }
    await preview('limited-user').expect(429)
      .expect(({ body }) => expect(body.error.code).toBe('RATE_LIMITED'));
    expect(handlers.get(TimetablesService)?.preview).toHaveBeenCalledTimes(10);
    await preview('other-user').expect(201);

    now = new Date(now.getTime() + 60_000);
    await preview('limited-user').expect(201);
  });

  it('rejects an unexpected timetable upload field', async () => {
    await request(app.getHttpServer()).post('/me/timetable/preview').set('x-role', 'student')
      .attach('file', document, filename).expect(400);
    expect(handlers.get(TimetablesService)?.preview).not.toHaveBeenCalled();
  });
});
