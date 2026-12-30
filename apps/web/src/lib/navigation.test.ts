import assert from 'node:assert/strict';
import { test } from 'vitest';
import { isActiveLink, navigationFor } from './navigation.ts';

test('guest and student menus exclude staff routes', () => {
  assert.deepEqual(navigationFor(null).map((link) => link.href), ['/', '/login']);
  assert.deepEqual(navigationFor('student').map((link) => link.href), ['/', '/leave']);
});
test('teacher and admin menus expose their own tasks', () => {
  assert.deepEqual(navigationFor('teacher').map((link) => link.href), ['/', '/courses', '/leave/review', '/live']);
  assert.deepEqual(navigationFor('admin').map((link) => link.href), ['/admin', '/admin/users', '/admin/rooms', '/admin/courses', '/live', '/admin/cameras', '/admin/video-views']);
});
test('course pages keep the right menu item selected', () => {
  assert.equal(isActiveLink('/courses', '/courses/c1/checkin', 'teacher'), true);
  assert.equal(isActiveLink('/admin/courses', '/courses/c1/checkin', 'admin'), true);
  assert.equal(isActiveLink('/live', '/courses/c1', 'admin'), false);
  assert.equal(isActiveLink('/live', '/live/s1', 'admin'), true);
  assert.equal(isActiveLink('/admin', '/admin/users', 'admin'), false);
  assert.equal(isActiveLink('/', '/courses', 'teacher'), false);
});
