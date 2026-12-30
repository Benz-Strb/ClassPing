import assert from 'node:assert/strict';
import { test } from 'vitest';
import { countAttendance, firstNameOf, initialOf, isOutNow, keepPlace, matchesCount, needsAttention } from './attendance.ts';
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

test('กดดูคนออกนอกห้องหลังจบคาบ เห็นคนที่เคยออก ไม่รวมออกแป๊บเดียว', () => {
  const brief = { outOfRoom: { ...out.outOfRoom, trips: [{ ...trip, brief: true }] } };
  assert.equal(matchesCount(row('present', out), 'out', 'ended'), true);
  assert.equal(matchesCount(row('present', brief), 'out', 'ended'), false);
  assert.equal(matchesCount(row('present'), 'out', 'ended'), false);
});

test('กดรอตรวจเห็นคนที่มีรอบออกนอกห้องรอตรวจด้วย', () => {
  assert.equal(matchesCount(row('present'), 'review', 'live', ['1']), true);
  assert.equal(matchesCount(row('present'), 'review', 'live', ['2']), false);
});

test('มีคนรอตรวจเพิ่มแทรกข้างหน้า ยังอยู่ที่คนที่กำลังดู', () => {
  const items = (...keys: string[]) => keys.map((key) => ({ key }));
  assert.deepEqual(keepPlace(items('b', 'c'), { key: '', index: 0 }), { item: { key: 'b' }, index: 0 });
  assert.deepEqual(keepPlace(items('a', 'b', 'c'), { key: 'b', index: 0 }), { item: { key: 'b' }, index: 1 });
  // ตรวจคนนั้นเสร็จแล้วไปคนถัดไป หมดท้ายรายการวนกลับคนแรก
  assert.deepEqual(keepPlace(items('a', 'c'), { key: 'b', index: 1 }), { item: { key: 'c' }, index: 1 });
  assert.deepEqual(keepPlace(items('a', 'b'), { key: 'c', index: 2 }), { item: { key: 'a' }, index: 0 });
});

test('ต้องดูก่อนคนอื่น: รอตรวจ ออกยังไม่กลับ หายนาน และหายไม่กลับ', () => {
  const away = (label: 'gone' | 'gone_no_return') => ({ outOfRoom: { totalSeconds: 60, minutes: 1, label, trips: [] } });
  assert.equal(needsAttention(row('pending'), 'ended'), true);
  assert.equal(needsAttention(row('present', out), 'live'), true);
  assert.equal(needsAttention(row('present', away('gone')), 'ended'), true);
  assert.equal(needsAttention(row('present', away('gone_no_return')), 'ended'), true);
  assert.equal(needsAttention(row(null, { absentByTime: true }), 'live'), false);
});

test('ออกแป๊บเดียวหรือกลับมาแล้ว ไม่ขึ้นว่ากำลังอยู่นอกห้อง', () => {
  const trips = (...list: Partial<typeof trip>[]) => row('present', { outOfRoom: { totalSeconds: 0, minutes: 0, label: null, trips: list.map((more) => ({ ...trip, ...more })) as never } });
  assert.equal(isOutNow(trips({ brief: true }), 'live'), false);
  assert.equal(isOutNow(trips({ backAt: '2026-12-24T03:00:00Z' as never }), 'live'), false);
  assert.equal(isOutNow(trips({ brief: true }, {}), 'live'), true);
  assert.equal(countAttendance({ rows: [row('pending')], tripReviews: [{}, {}] as never, session: { status: 'live' } }).review, 3);
});
