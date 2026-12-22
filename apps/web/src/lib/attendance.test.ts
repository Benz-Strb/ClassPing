import assert from 'node:assert/strict';
import { test } from 'vitest';
import { countAttendance, firstNameOf, initialOf, matchesCount, needsAttention } from './attendance.ts';
import type { AttendanceRow } from './types.ts';

const trip = { id: 't', outAt: '', backAt: null, backBy: null, seconds: 60, brief: false, imageUrl: null, suggestedBackAt: null };
const row = (status: AttendanceRow['status'], more: Partial<AttendanceRow> = {}): AttendanceRow => ({
  studentCode: '1', fullName: null, faceEnrolled: true, status, absentByTime: false, firstSeenAt: null, confidence: null, imageUrl: null,
  updatedBy: null, reviewReason: null, outOfRoom: { totalSeconds: 0, minutes: 0, label: null, trips: [] }, ...more,
});
const out = { outOfRoom: { totalSeconds: 60, minutes: 1, label: 'out_now' as const, trips: [trip] } };

test('ขาดเพราะเลยเวลานับเป็นขาด ไม่ใช่ยังไม่เห็น', () => {
  const rows = [row('present', out), row('late'), row('pending'), row(null), row(null, { absentByTime: true }), row('leave'), row('absent')];
  const count = countAttendance({ rows, tripReviews: [], session: { status: 'live' } });
  assert.deepEqual(count, { total: 7, joined: 3, present: 1, late: 1, leave: 1, absent: 2, review: 1, unseen: 1, out: 1 });
  for (const key of ['joined', 'late', 'absent', 'unseen', 'out', 'review'] as const) {
    assert.equal(rows.filter((item) => matchesCount(item, key, 'live')).length, count[key], key);
  }
});

test('จบคาบแล้วไม่นับว่ากำลังอยู่นอกห้อง และไม่ต้องตามคนที่ยังไม่เห็น', () => {
  assert.equal(countAttendance({ rows: [row('present', out)], tripReviews: [], session: { status: 'ended' } }).out, 0);
  assert.equal(needsAttention(row(null), 'live'), true);
  assert.equal(needsAttention(row(null), 'ended'), false);
  assert.equal(needsAttention(row('present'), 'live'), false);
});

test('ตัวอักษรแรกข้ามคำนำหน้าและสระหน้า', () => {
  assert.equal(initialOf('นางสาวเอมอร ใจดี'), 'อ');
  assert.equal(initialOf('John Doe'), 'J');
  assert.equal(initialOf(null), '');
  assert.equal(firstNameOf('นายภูริณัฐ ตั้งใจ', '66'), 'ภูริณัฐ');
  assert.equal(firstNameOf(null, '66'), '66');
});
