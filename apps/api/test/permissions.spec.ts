import 'reflect-metadata';
import { RequestMethod, type Type } from '@nestjs/common';
import { AppModule } from '../src/app.module.js';
import { IS_PUBLIC_KEY, ROLES_KEY } from '../src/auth/auth.decorators.js';

// ใครเรียกเส้นทางไหนได้ เพิ่มเส้นทางใหม่ต้องมาเลือกที่นี่ด้วย ลืมใส่ @Roles จะเห็นทันที
const access: Record<string, string[]> = {
  'ไม่ต้องเข้าสู่ระบบ': [
    'GET /clips/:token', 'GET /clips/:token/index.m3u8', 'GET /clips/:token/init.mp4', 'GET /clips/:token/seg/:n', 'GET /health', 'POST /media/auth',
  ],
  'กล้องที่มีรหัส': [
    'GET /camera/commands', 'POST /camera/commands/:id', 'POST /camera/door', 'POST /camera/faces', 'POST /camera/frames', 'GET /camera/results',
    'GET /camera/session',
  ],
  'ทุกคนที่เข้าสู่ระบบ': [
    'GET /me', 'POST /me/consent', 'GET /me/face', 'PUT /me/face/:pose', 'POST /me/identity',
  ],
  'student': [
    'POST /leave-requests', 'GET /leave-requests/mine', 'POST /leave-requests/preview', 'GET /leave-requests/sessions', 'GET /me/reports/attendance',
    'GET /me/reports/attendance/:courseId', 'GET /me/notices', 'POST /me/notices/seen', 'GET /me/notices/settings', 'PUT /me/notices/settings',
    'GET /me/notices/unread', 'DELETE /me/push-device', 'PUT /me/push-device', 'GET /me/studies', 'DELETE /me/timetable', 'GET /me/timetable', 'PUT /me/timetable',
    'POST /me/timetable/enroll', 'POST /me/timetable/preview', 'POST /me/timetable/verify-owner',
  ],
  'student teacher': [
    'GET /leave-requests/:id/evidence',
  ],
  'teacher': [
    'POST /leave-requests/:id/review', 'GET /leave-requests/pending', 'GET /leave-requests/review', 'DELETE /teacher/timetable',
    'GET /teacher/timetable', 'POST /teacher/timetable/import', 'POST /teacher/timetable/preview',
  ],
  'teacher admin': [
    'GET /courses', 'POST /courses', 'GET /courses/:courseId/reports/attendance', 'GET /courses/:courseId/reports/attendance/preview',
    'GET /courses/:courseId/reports/attendance/xlsx,attendance/pdf,attendance/csv', 'GET /courses/:courseId/reports/exam-rights', 'DELETE /courses/:id', 'GET /courses/:id', 'PATCH /courses/:id',
    'GET /courses/:id/exams', 'POST /courses/:id/exams', 'GET /courses/:id/out-of-room', 'GET /courses/:id/overrides', 'GET /courses/:id/rules',
    'PUT /courses/:id/rules', 'GET /courses/:id/schedules', 'POST /courses/:id/schedules', 'GET /courses/:id/sessions', 'GET /courses/:id/students',
    'POST /courses/:id/students', 'DELETE /courses/:id/students/:code', 'POST /courses/:id/timetable/import', 'POST /courses/:id/timetable/preview',
    'DELETE /exams/:id', 'PATCH /exams/:id', 'GET /live/sessions', 'GET /rooms', 'DELETE /schedules/:id', 'PATCH /schedules/:id',
    'DELETE /schedules/:id/overrides/:date', 'PUT /schedules/:id/overrides/:date', 'GET /sessions/:id/attendance',
    'PATCH /sessions/:id/attendance/:code', 'POST /sessions/:id/attendance/:code/review', 'POST /sessions/:id/live', 'GET /sessions/:id/live/faces',
    'GET /sessions/:id/recording', 'POST /sessions/:id/recording/link', 'DELETE /sessions/:id/trips/:tripId', 'PATCH /sessions/:id/trips/:tripId',
    'POST /sessions/:id/trips/:tripId/review', 'GET /teachers',
  ],
  'admin': [
    'GET /admin/cameras', 'GET /admin/cameras/:cameraId/commands', 'POST /admin/cameras/:cameraId/goto', 'GET /admin/cameras/:cameraId/presets',
    'POST /admin/cameras/:cameraId/setup', 'GET /admin/cameras/:cameraId/snapshot', 'POST /admin/cameras/:cameraId/snapshot',
    'GET /admin/cameras/:cameraId/zones', 'PUT /admin/cameras/:cameraId/zones', 'GET /admin/rooms', 'POST /admin/rooms', 'POST /admin/rooms/import',
    'GET /admin/users', 'PATCH /admin/users/:id/role', 'GET /admin/video-views', 'DELETE /users/:id/face',
  ],
};

const limits: Record<string, string> = {
  'POST /courses/:id/timetable/preview': 'TimetablePreviewLimitGuard',
  'POST /leave-requests': 'SubmitLimitGuard',
  'POST /leave-requests/preview': 'PreviewLimitGuard',
  'POST /me/identity': 'IdentityLimitGuard',
  'POST /me/timetable/preview': 'TimetablePreviewLimitGuard',
  'POST /teacher/timetable/preview': 'TimetablePreviewLimitGuard',
};

interface Route { path: string; who: string; limit?: string }

function routes(): Route[] {
  const seen = new Set<unknown>();
  const found: Route[] = [];
  const walk = (entry: Type | { module: Type }) => {
    const module = 'module' in entry ? entry.module : entry;
    if (seen.has(module)) return;
    seen.add(module);
    for (const controller of (Reflect.getMetadata('controllers', module) ?? []) as Type[]) {
      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = (controller.prototype as Record<string, object>)[name];
        const method = Reflect.getMetadata('method', handler) as RequestMethod | undefined;
        if (method === undefined) continue;
        const read = <T>(key: string) => (Reflect.getMetadata(key, handler) ?? Reflect.getMetadata(key, controller)) as T | undefined;
        const guards = [controller, handler].flatMap((target) => (Reflect.getMetadata('__guards__', target) ?? []) as Type[]).map((guard) => guard.name);
        const camera = guards.includes('CameraGuard');
        const path = `/${Reflect.getMetadata('path', controller)}/${Reflect.getMetadata('path', handler)}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
        found.push({
          path: `${RequestMethod[method]} ${path}`,
          who: camera ? 'กล้องที่มีรหัส' : read(IS_PUBLIC_KEY) ? 'ไม่ต้องเข้าสู่ระบบ' : (read<string[]>(ROLES_KEY)?.join(' ') ?? 'ทุกคนที่เข้าสู่ระบบ'),
          limit: guards.find((guard) => guard.includes('Limit')),
        });
      }
    }
    for (const next of (Reflect.getMetadata('imports', module) ?? []) as Type[]) walk(next);
  };
  walk(AppModule);
  return found;
}

it('แต่ละเส้นทางเปิดให้คนที่ควรเรียกได้เท่านั้น', () => {
  const actual: Record<string, string[]> = Object.fromEntries(Object.keys(access).map((who) => [who, []]));
  for (const { path, who } of routes()) (actual[who] ??= []).push(path);
  const sorted = (table: Record<string, string[]>) => Object.fromEntries(Object.entries(table).map(([who, paths]) => [who, paths.toSorted()]));
  expect(sorted(actual)).toEqual(sorted(access));
});

it('เส้นทางที่อ่านเอกสารหรือเทียบหน้าจำกัดจำนวนครั้ง', () => {
  expect(Object.fromEntries(routes().flatMap(({ path, limit }) => (limit ? [[path, limit]] : [])))).toEqual(limits);
});
