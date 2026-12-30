import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Course, Schedule, SessionView } from './types.ts';
import { buildWeek, hourRange, lanesOf } from './week.ts';

const course: Course = { id: 'c1', code: 'IT305', name: 'HCI', section: '01', teacherId: 't1' };
const schedule: Schedule = { id: 's1', courseId: 'c1', weekday: 2, startTime: '18:00:00', endTime: '21:00:00', roomId: 'r1', roomName: '593', courseCode: 'IT305' };
const session: SessionView = {
  id: 'x1', kind: 'class', title: null, scheduleId: 's1', courseId: 'c1', roomId: 'r1', roomName: '593', onDate: '2026-12-22',
  startsAt: '2026-12-22T11:00:00.000Z', endsAt: '2026-12-22T14:00:00.000Z', status: 'upcoming', cancelled: false,
};

test('สัปดาห์ที่ระบบยังไม่เปิดคาบ เติมจากตารางประจำ', () => {
  const items = buildWeek([{ course, sessions: [], schedules: [schedule], overrides: [] }], '2027-01-04', '2026-12-22');
  assert.equal(items.length, 1);
  assert.equal(items[0].sessionId, null);
  assert.equal(items[0].onDate, '2027-01-05');
  assert.equal(items[0].startsAt, '2027-01-05T11:00:00.000Z');
});

test('มีคาบจริงแล้วไม่แสดงซ้ำ และวันที่ผ่านไปไม่เติมให้', () => {
  assert.equal(buildWeek([{ course, sessions: [{ ...session, onDate: '2026-12-29' }], schedules: [schedule], overrides: [] }], '2026-12-28', '2026-12-22').length, 1);
  assert.equal(buildWeek([{ course, sessions: [], schedules: [schedule], overrides: [] }], '2026-12-21', '2026-12-22').length, 0);
});

test('คาบที่งดหรือเปลี่ยนเวลาไว้ล่วงหน้าแสดงตามนั้น', () => {
  const change = { scheduleId: 's1', onDate: '2027-01-05', cancelled: true, roomId: 'r2', startTime: '13:00:00', endTime: '15:00:00' };
  const [item] = buildWeek([{ course, sessions: [], schedules: [schedule], overrides: [change] }], '2027-01-04', '2026-12-22', { r2: '597' });
  assert.equal(item.cancelled, true);
  assert.equal(item.roomName, '597');
  assert.equal(item.startsAt, '2027-01-05T06:00:00.000Z');
});

test('ช่วงเวลาขยายตามคาบค่ำ และคาบทับกันแยกชั้น', () => {
  const items = buildWeek([{ course, sessions: [session, { ...session, id: 'x2', scheduleId: null }], schedules: [], overrides: [] }], '2026-12-21', '2026-12-22');
  assert.deepEqual(hourRange(items), { from: 8, to: 21 });
  assert.deepEqual(hourRange([]), { from: 8, to: 17 });
  assert.deepEqual(lanesOf(items, (item) => [Date.parse(item.startsAt), Date.parse(item.endsAt)]).map(({ lane, lanes }) => [lane, lanes]), [[0, 2], [1, 2]]);
});

test('คาบสอบแทนคาบเรียนที่ทับกัน ไม่ขึ้นสองคาบ คาบสอบที่ยกเลิกหรือไม่ทับไม่มีผล', () => {
  const [plain] = buildWeek([{ course, sessions: [], schedules: [schedule], overrides: [] }], '2027-01-04', '2026-12-22');
  const exam = (more: object) => ({ ...session, id: 'exam', scheduleId: null, kind: 'exam' as const, onDate: plain.onDate, startsAt: plain.startsAt, endsAt: plain.endsAt, ...more });
  const kinds = (item: ReturnType<typeof exam>) => buildWeek([{ course, sessions: [item], schedules: [schedule], overrides: [] }], '2027-01-04', '2026-12-22').map((row) => row.kind).sort();
  assert.deepEqual(kinds(exam({})), ['exam']);
  assert.deepEqual(kinds(exam({ cancelled: true })), ['class', 'exam']);
  assert.deepEqual(kinds(exam({ startsAt: plain.endsAt, endsAt: new Date(Date.parse(plain.endsAt) + 3600_000).toISOString() })), ['class', 'exam']);
});

test('คาบที่ต่อเวลากันพอดีไม่ต้องแบ่งชั้น', () => {
  const lanes = (...spans: [number, number][]) => lanesOf(spans, (span) => span).map(({ lane, lanes: count }) => [lane, count]);
  assert.deepEqual(lanes([9, 12], [12, 15]), [[0, 1], [0, 1]]);
  assert.deepEqual(lanes([9, 12], [11, 15], [16, 17]), [[0, 2], [1, 2], [0, 1]]);
});

test('คาบสอบเลิกพอดีกับที่คาบเรียนเริ่ม คาบเรียนยังอยู่ และทั้งสัปดาห์มีแค่ 7 วัน', () => {
  const daily = Array.from({ length: 7 }, (_, weekday) => ({ ...schedule, id: `d${weekday}`, weekday }));
  const week = (sessions: SessionView[]) => buildWeek([{ course, sessions, schedules: daily, overrides: [] }], '2027-01-04', '2026-12-22');
  assert.deepEqual(week([]).map((item) => item.onDate), ['04', '05', '06', '07', '08', '09', '10'].map((day) => `2027-01-${day}`));
  assert.ok(week([]).every((item) => item.cancelled === false));
  const exam = { ...session, id: 'exam', scheduleId: null, kind: 'exam' as const, onDate: '2027-01-05', startsAt: '2027-01-05T08:00:00.000Z', endsAt: '2027-01-05T11:00:00.000Z' };
  assert.equal(week([exam]).length, 8);
});

test('คาบของตารางเดียวกันคนละวัน หรือวันเดียวกันคนละตาราง ไม่ทำให้คาบอื่นหาย', () => {
  const sessions = [{ ...session, onDate: '2027-01-12' }, { ...session, id: 'x3', scheduleId: 'อื่น', onDate: '2027-01-05', startsAt: '2027-01-05T01:00:00Z', endsAt: '2027-01-05T03:00:00Z' }];
  const items = buildWeek([{ course, sessions, schedules: [schedule], overrides: [] }], '2027-01-04', '2026-12-22');
  assert.equal(items.filter((item) => item.sessionId === null).length, 1);
});

test('คาบที่เริ่มหรือเลิกกลางชั่วโมงเห็นครบ คาบถึงเที่ยงคืนไม่ถูกตัด', () => {
  const at = (from: string, to: string) => ({ startsAt: `2026-12-24T${from}:00+07:00`, endsAt: to === '24:00' ? '2026-12-25T00:00:00+07:00' : `2026-12-24T${to}:00+07:00` }) as Parameters<typeof hourRange>[0][number];
  assert.deepEqual(hourRange([at('07:30', '17:30')]), { from: 7, to: 18 });
  assert.deepEqual(hourRange([at('08:30', '16:30')]), { from: 8, to: 17 });
  assert.deepEqual(hourRange([at('20:00', '24:00')]), { from: 8, to: 24 });
});
