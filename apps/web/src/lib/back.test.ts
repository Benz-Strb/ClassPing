import assert from 'node:assert/strict';
import { test } from 'vitest';
import { backTo, nextOrigins } from './back.ts';

const visit = (...pages: string[]) => pages.reduce(nextOrigins, { course: null, live: null } as ReturnType<typeof nextOrigins>);
const courses = { href: '/courses', label: 'รายวิชา' };

test('เข้ารายวิชาจากหน้าแรก เปลี่ยนแท็บหรือเข้ากล้องแล้วยังกลับหน้าแรก', () => {
  const origins = visit('/', '/courses/c1/checkin/s1', '/courses/c1/students', '/live/s1', '/courses/c1/students');
  assert.deepEqual(backTo(origins.course, 'teacher', courses), { href: '/', label: 'หน้าหลัก' });
});
test('เข้าจากรายการวิชาหรือใบลา กลับไปหน้านั้น', () => {
  assert.deepEqual(backTo(visit('/', '/courses', '/courses/c1/checkin').course, 'teacher', courses), courses);
  assert.deepEqual(backTo(visit('/leave/review', '/courses/c1/checkin').course, 'teacher', courses), { href: '/leave/review', label: 'ใบลา' });
});
test('กล้องกลับไปหน้าที่กดเข้ามา', () => {
  const live = { href: '/live', label: 'กล้อง' };
  assert.equal(backTo(visit('/', '/live/s1').live, 'teacher', live).href, '/');
  assert.deepEqual(backTo(visit('/', '/courses/c1/checkin/s1', '/live/s1').live, 'teacher', live), { href: '/courses/c1/checkin/s1', label: 'รายวิชา' });
  assert.deepEqual(backTo(visit('/live', '/live/s1').live, 'teacher', live), live);
});
test('เปิดลิงก์ตรงๆ หรือค้างมาจากบัญชีอื่น กลับไปหน้ารายการ', () => {
  assert.deepEqual(backTo(visit('/courses/c1/checkin').course, 'teacher', courses), courses);
  assert.deepEqual(backTo('/admin/users', 'teacher', courses), courses);
  assert.deepEqual(backTo('/', 'admin', { href: '/admin/courses', label: 'รายวิชา' }), { href: '/admin/courses', label: 'รายวิชา' });
});
