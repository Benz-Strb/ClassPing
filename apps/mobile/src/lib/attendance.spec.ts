import { expect, it } from 'vitest';
import { byMonth, filterHistory, formatBuddhistDate, formatOutOfRoom, formatRate, NO_HISTORY_FILTER, parseFilterDate, startedSessions, type AttendedSession } from './attendance';

it('แสดงวันที่เป็น พ.ศ.', () => {
  expect(formatBuddhistDate('2026-11-07')).toBe('7 พ.ย. 2569');
  expect(formatBuddhistDate('ไม่ใช่วันที่')).toBe('ไม่ใช่วันที่');
});

it('ช่องกรองวันที่รับปี พ.ศ. แล้วแปลงเป็น ค.ศ.', () => {
  expect(parseFilterDate('2569-11-07')).toEqual({ ok: true, value: '2026-11-07' });
  expect(parseFilterDate('2026-11-07')).toEqual({ ok: true, value: '2026-11-07' });
  expect(parseFilterDate('  ')).toEqual({ ok: true, value: null });
});

it('ช่องกรองวันที่ปฏิเสธรูปแบบหรือวันที่ที่ไม่มีจริง', () => {
  for (const text of ['07/11/2569', '2569-13-01', '2026-02-30', 'abc']) {
    expect(parseFilterDate(text)).toMatchObject({ ok: false });
  }
});

it('อัตราเป็น - เมื่อยังไม่มีคาบตัดสินผล', () => {
  expect(formatRate({ total: 1, pending: 1 }, 0)).toBe('-');
  expect(formatRate({ total: 2, pending: 0 }, 50)).toBe('50%');
});

it('เวลานอกห้องแสดงเป็นนาที และไม่แสดงเมื่อเป็นศูนย์', () => {
  expect(formatOutOfRoom(0)).toBeNull();
  expect(formatOutOfRoom(30)).toBe('นอกห้อง ไม่ถึง 1 นาที');
  expect(formatOutOfRoom(125)).toBe('นอกห้อง 2 นาที');
});

const attended = (sessionId: string, onDate: string, more: Partial<AttendedSession> = {}): AttendedSession => ({
  sessionId, onDate, startsAt: `${onDate}T02:00:00Z`, endsAt: `${onDate}T05:00:00Z`, kind: 'class', title: null, status: 'present', ...more,
});
const history = [
  attended('a', '2026-11-20'),
  attended('b', '2026-12-04', { status: 'absent' }),
  attended('c', '2026-12-11', { kind: 'exam' }),
  attended('d', '2026-12-11', { startsAt: '2026-12-11T06:00:00Z' }),
];
const ids = (sessions: AttendedSession[]) => sessions.map(({ sessionId }) => sessionId);

it('ประวัติเข้าเรียนเรียงคาบล่าสุดก่อน และไม่แก้ลำดับของข้อมูลเดิม', () => {
  expect(ids(filterHistory(history, NO_HISTORY_FILTER))).toEqual(['d', 'c', 'b', 'a']);
  expect(ids(history)).toEqual(['a', 'b', 'c', 'd']);
});

it('กรองประวัติตามผล ประเภท และวันพร้อมกันได้', () => {
  expect(ids(filterHistory(history, { ...NO_HISTORY_FILTER, status: 'absent' }))).toEqual(['b']);
  expect(ids(filterHistory(history, { ...NO_HISTORY_FILTER, onDate: '2026-12-11' }))).toEqual(['d', 'c']);
  expect(ids(filterHistory(history, { status: 'present', kind: 'exam', onDate: '2026-12-11' }))).toEqual(['c']);
  expect(filterHistory(history, { status: 'late', kind: null, onDate: null })).toEqual([]);
});

it('แบ่งประวัติเป็นเดือนตามลำดับเดิม', () => {
  expect(byMonth(filterHistory(history, NO_HISTORY_FILTER)).map(({ month, sessions }) => [month, ids(sessions)])).toEqual([['2026-12', ['d', 'c', 'b']], ['2026-11', ['a']]]);
  expect(byMonth([])).toEqual([]);
});

it('คาบที่ยังไม่เริ่มไม่นับเป็นประวัติ คาบที่กำลังเรียนนับ', () => {
  const [, , , last] = history;
  expect(ids(startedSessions(history, Date.parse(last.startsAt)))).toEqual(['a', 'b', 'c', 'd']);
  expect(ids(startedSessions(history, Date.parse(last.startsAt) - 1))).toEqual(['a', 'b', 'c']);
});
