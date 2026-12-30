import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { backTo, nextOrigins, recordPage } from './back.ts';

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
test('จำหน้าที่ผ่านมาไว้ในแท็บ เบราว์เซอร์ที่ไม่ให้เก็บก็ยังใช้เว็บต่อได้', () => {
  const saved = new Map<string, string>([['classping:origins', 'ข้อมูลเสีย']]);
  vi.stubGlobal('window', { dispatchEvent: vi.fn() });
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
  recordPage('/leave/review');
  recordPage('/courses/c1/checkin');
  assert.deepEqual(JSON.parse(saved.get('classping:origins')!), { course: '/leave/review', live: '/courses/c1/checkin' });
  const blocked = () => { throw new Error('SecurityError'); };
  vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked });
  assert.doesNotThrow(() => recordPage('/'));
  vi.unstubAllGlobals();
});

test('เข้าวิชาจากหน้าที่ลึกกว่ารายการ กลับไปหน้าเดิมทั้งที่อยู่ ไม่ใช่แค่รายการ', () => {
  assert.deepEqual(backTo('/live/room-1', 'teacher', courses).href, '/live/room-1');
  assert.deepEqual(backTo('/courses/c9/students', 'teacher', courses), { href: '/courses/c9/students', label: 'รายวิชา' });
  // หน้ารายการเอง ใช้ชื่อที่หน้านั้นบอกมา
  assert.deepEqual(backTo('/courses', 'teacher', { href: '/courses', label: 'วิชาของฉัน' }), { href: '/courses', label: 'วิชาของฉัน' });
});
