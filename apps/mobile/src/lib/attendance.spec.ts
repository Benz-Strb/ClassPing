import { expect, it } from 'vitest';
import { byMonth, filterHistory, formatBuddhistDate, formatDays, formatOutOfRoom, formatRate, missedNote, nextSessions, sameResult, NO_HISTORY_FILTER, pickDay, parseFilterDate, startedSessions, type AttendedSession } from './attendance';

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

it('ขาดและลาครบพอดียังสอบได้ เกินถึงหมดสิทธิ์', () => {
  expect(missedNote({ count: 1, max: 3 })).toEqual({ text: 'ขาดหรือลาได้อีก 2 ครั้ง', tone: null });
  expect(missedNote({ count: 3, max: 3 })).toEqual({ text: 'ขาดหรือลาอีกครั้งจะหมดสิทธิ์สอบ', tone: 'warning' });
  expect(missedNote({ count: 4, max: 3 })).toEqual({ text: 'หมดสิทธิ์สอบ', tone: 'danger' });
  // ตั้งไว้ 0 คือขาดหรือลาไม่ได้เลย
  expect(missedNote({ count: 0, max: 0 }).tone).toBe('warning');
  expect(missedNote({ count: 1, max: 0 }).tone).toBe('danger');
});

it('ผลของวิชาในหน้ารวมกับหน้าวิชาตรงกันหรือไม่', () => {
  const counts = { present: 4, late: 1, absent: 1, leave: 1, pending: 1, total: 8 };
  const listed = { counts, attendanceRate: 85.7, missed: { count: 2, max: 3 } };
  expect(sameResult(listed, { missed: { max: 3, count: 2 }, attendanceRate: 85.7, counts: { ...counts } })).toBe(true);
  expect(sameResult({ counts, attendanceRate: 85.7 }, { counts, attendanceRate: 85.7, missed: null })).toBe(true);
  expect(sameResult(listed, { ...listed, counts: { ...counts, pending: 0, present: 5 } })).toBe(false);
  expect(sameResult(listed, { ...listed, missed: { count: 3, max: 3 } })).toBe(false);
  expect(sameResult(listed, { ...listed, missed: { count: 2, max: 5 } })).toBe(false);
  expect(sameResult(listed, { ...listed, missed: null })).toBe(false);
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
  expect(ids(filterHistory(history, { ...NO_HISTORY_FILTER, days: { from: '2026-12-11', to: '2026-12-11' } }))).toEqual(['d', 'c']);
  expect(ids(filterHistory(history, { status: 'present', kind: 'exam', days: { from: '2026-12-11', to: '2026-12-11' } }))).toEqual(['c']);
  expect(filterHistory(history, { status: 'late', kind: null, days: null })).toEqual([]);
});

it('แตะสองวันได้ช่วง แตะต่อคือเริ่มใหม่ แตะวันเดียวซ้ำคือเลิก', () => {
  const one = pickDay(null, '2026-12-11');
  expect(one).toEqual({ from: '2026-12-11', to: '2026-12-11' });
  expect(pickDay(one, '2026-12-11')).toBeNull();
  const range = { from: '2026-11-30', to: '2026-12-11' };
  expect(pickDay(one, '2026-11-30')).toEqual(range);
  expect(pickDay({ from: '2026-11-30', to: '2026-11-30' }, '2026-12-11')).toEqual(range);
  expect(pickDay(range, '2026-12-11')).toEqual(one);
  expect(ids(filterHistory(history, { ...NO_HISTORY_FILTER, days: { from: '2026-12-01', to: '2026-12-11' } }))).toEqual(history.filter(({ onDate }) => onDate >= '2026-12-01' && onDate <= '2026-12-11').map(({ sessionId }) => sessionId).reverse());
});

it.each([
  ['2026-12-12', '2026-12-12', '12 ธ.ค. 2569'],
  ['2026-12-12', '2026-12-18', '12–18 ธ.ค. 2569'],
  ['2026-11-28', '2026-12-05', '28 พ.ย. – 5 ธ.ค. 2569'],
  ['2026-12-28', '2027-01-05', '28 ธ.ค. 2569 – 5 ม.ค. 2570'],
])('ช่วงวันที่ %s ถึง %s', (from, to, text) => { expect(formatDays({ from, to })).toBe(text); });

it('คาบถัดไปนับคาบที่กำลังเรียนด้วย หมดเทอมแล้วไม่มี', () => {
  const [first, , , last] = history;
  expect(nextSessions(history, Date.parse(first.startsAt))[0].sessionId).toBe('a');
  expect(nextSessions([...history].reverse(), 0)[0].sessionId).toBe('a');
  expect(nextSessions(history, Date.parse(last.endsAt) + 9e9)).toEqual([]);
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

it('คาบที่เลิกพอดีไม่ใช่คาบที่จะถึงแล้ว ส่วนคาบที่เริ่มพอดีนับเป็นประวัติ', () => {
  const [now, later] = [attended('จบ', '2026-12-10'), attended('หน้า', '2026-12-17')];
  expect(nextSessions([later, now], Date.parse(now.endsAt) - 1)).toEqual([now]);
  expect(nextSessions([later, now], Date.parse(now.endsAt))).toEqual([later]);
  expect(startedSessions([now, later], Date.parse(now.startsAt))).toEqual([now]);
});

it('คาบที่จะถึงยังไม่ใช่สอบ บอกสอบครั้งถัดไปด้วย สอบที่จะถึงเองไม่ขึ้นซ้ำ', () => {
  const [klass, other] = [attended('เรียน', '2026-12-10'), attended('เรียนต่อ', '2026-12-17')];
  const [mid, final] = [{ ...attended('กลางภาค', '2026-12-24'), kind: 'exam' as const }, { ...attended('ปลายภาค', '2026-12-31'), kind: 'exam' as const }];
  const all = [final, other, mid, klass];
  expect(nextSessions(all, 0)).toEqual([klass, mid]);
  expect(nextSessions(all, Date.parse(other.endsAt))).toEqual([mid]);
  expect(nextSessions(all, Date.parse(mid.endsAt))).toEqual([final]);
});
