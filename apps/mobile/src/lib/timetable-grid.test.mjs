import assert from 'node:assert/strict';
import { test } from 'vitest';
import { buildTimetableGrid, roomLabel, timeMinutes, weekDays } from './timetable-grid.ts';

const entry = {
  courseCode: 'CE360', courseName: 'เทคโนโลยีบล็อกเชน', section: '511',
  roomName: '51106', teacherName: 'ดร. สมชาย ใจดี', weekday: 1,
  startTime: '09:00', endTime: '10:30',
};

test('positions half-hour cards proportionally and orders weekdays Sunday first', () => {
  const grid = buildTimetableGrid([entry, { ...entry, weekday: 0, startTime: '13:30', endTime: '16:30' }]);
  const [sunday, monday] = grid.placements;
  assert.deepEqual([sunday.weekday, monday.weekday], [0, 1]);
  assert.equal(monday.x, 284);
  assert.equal(monday.width, 262);
  assert.equal(sunday.x, 1094);
  assert.ok(monday.y > sunday.y);
  assert.ok(grid.xml.indexOf('อาทิตย์') < grid.xml.indexOf('จันทร์'));
});

test('groups the week by day from Sunday, sorted by time, and keeps incomplete rows apart', () => {
  const late = { ...entry, startTime: '13:00', endTime: '16:00' };
  const sunday = { ...entry, weekday: 0 };
  const undated = { ...entry, weekday: null };
  const { days, unplaced } = weekDays([late, undated, entry, sunday]);
  assert.deepEqual(days.map(day => day.weekday), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(days[0].rows, [sunday]);
  assert.deepEqual(days[1].rows, [entry, late]);
  assert.deepEqual(days[2].rows, []);
  assert.deepEqual(unplaced, [undated]);
});

test('separates simultaneous courses and reuses lanes after a course ends', () => {
  const grid = buildTimetableGrid([
    entry, { ...entry, startTime: '09:30', endTime: '11:00' },
    { ...entry, startTime: '10:30', endTime: '12:00' },
  ]);
  assert.deepEqual(grid.placements.map(card => card.lane), [0, 1, 0]);
});

test('expands hours and excludes incomplete or invalid times without guessing', () => {
  const grid = buildTimetableGrid([
    { ...entry, startTime: '06:30', endTime: '22:00' },
    { ...entry, weekday: null }, { ...entry, startTime: '25:00' },
    { ...entry, startTime: '12:00', endTime: '09:00' },
  ]);
  assert.equal(grid.omitted, 3);
  assert.equal(grid.placements.length, 1);
  assert.equal(grid.width, 100 + 16 * 180);
  assert.equal(timeMinutes('09:60'), null);
});

test('escapes OCR text in exported SVG and retains all course details', () => {
  const grid = buildTimetableGrid([{ ...entry, courseName: '<script>& test' }]);
  assert.ok(!grid.xml.includes('<script>'));
  assert.ok(grid.xml.includes('&lt;script&gt;&amp;'));
  for (const value of ['CE360', '511', '51106', '09:00', '10:30', 'สมชาย']) assert.ok(grid.xml.includes(value));
});

test('adds the word room only to room numbers', () => {
  assert.equal(roomLabel('7-304'), 'ห้อง 7-304');
  assert.equal(roomLabel('ออนไลน์'), 'ออนไลน์');
  assert.ok(!buildTimetableGrid([{ ...entry, roomName: 'ออนไลน์' }]).xml.includes('ห้อง ออนไลน์'));
});
