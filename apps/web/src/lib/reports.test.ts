import assert from 'node:assert/strict';
import { test } from 'vitest';
import { buildReportQuery, formatRate, frequentAbsences, rateOf, weeklySummary } from './reports.ts';

test('สร้าง query เดียวกันจากตัวกรองที่นำไปใช้แล้ว รวมตัวกรองคาบเรียน', () => {
  assert.equal(
    buildReportQuery({
      kind: 'exam',
      sessionId: 'session-1',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      studentCode: ' 66000001 ',
    }),
    '?kind=exam&sessionId=session-1&startDate=2026-10-01&endDate=2026-10-31&studentCode=66000001',
  );
});

test('ไม่สร้าง query เมื่อใช้ตัวกรองค่าเริ่มต้น', () => {
  assert.equal(
    buildReportQuery({
      kind: 'all',
      sessionId: '',
      startDate: '',
      endDate: '',
      studentCode: '',
    }),
    '',
  );
});

test('ยังไม่มีคาบตัดสินผลแสดง - ไม่ใช่ 0%', () => {
  assert.equal(formatRate({ total: 0, pending: 0 }, 0), '-');
  assert.equal(formatRate({ total: 2, pending: 2 }, 0), '-');
  assert.equal(formatRate({ total: 3, pending: 1 }, 50), '50%');
  assert.equal(formatRate({ total: 2, pending: 0 }, 0), '0%');
});

const counts = (present: number, late: number, absent: number, leave: number, pending: number) =>
  ({ present, late, absent, leave, pending, total: present + late + absent + leave + pending });

test('อัตราเข้าเรียนใช้สูตรเดียวกับ API และยังไม่มีผลเป็น null', () => {
  assert.equal(rateOf(counts(6, 2, 1, 1, 5)), 90);
  assert.equal(rateOf(counts(0, 0, 0, 0, 3)), null);
});

test('หาคนขาดบ่อยจากคาบล่าสุด ข้ามคาบที่ยังไม่มีผล', () => {
  const student = (code: string, statuses: string[]) => ({
    studentCode: code, fullName: code, userId: null, totalSessions: statuses.length, attendanceRate: 0, outOfRoomSeconds: 0, missed: null,
    counts: counts(0, 0, statuses.filter((status) => status === 'absent').length, 0, 0),
    sessions: statuses.map((status, index) => ({
      sessionId: `${index}`, onDate: `2026-12-0${index + 1}`, startsAt: `2026-12-0${index + 1}T06:00:00Z`, endsAt: '', kind: 'class' as const, title: null,
      status: status as 'present',
    })),
  });
  const list = frequentAbsences([
    student('a', ['present', 'absent', 'absent', 'unrecorded']),
    student('b', ['absent', 'present', 'absent', 'present', 'absent', 'present']),
    student('c', ['absent', 'present', 'absent']),
    // ขาดติดกันเท่ากัน คนที่ขาดรวมมากกว่าขึ้นก่อน
    student('d', ['absent', 'present', 'absent', 'absent']),
  ]);
  assert.deepEqual(list.map(({ studentCode, streak, absent }) => [studentCode, streak, absent]), [['d', 2, 3], ['a', 2, 2], ['b', 0, 3]]);
});

test('รวมคาบเป็นรายสัปดาห์ เริ่มวันจันทร์', () => {
  const session = (onDate: string) => ({
    sessionId: onDate, onDate, startsAt: '', endsAt: '', kind: 'class' as const, title: null, roomName: '', counts: counts(1, 0, 1, 0, 0),
  });
  assert.deepEqual(
    weeklySummary([session('2026-12-22'), session('2026-12-20'), session('2026-12-21')]).map(({ week, sessions, counts: sum }) => [week, sessions, sum.total]),
    [['2026-12-14', 1, 2], ['2026-12-21', 2, 4]],
  );
});

test('ลาล่วงหน้าของคาบที่ยังไม่ถึง ไม่ทำให้คนที่ขาดติดกันหายจากรายการ', () => {
  const at = (day: string, status: 'absent' | 'leave') => ({
    sessionId: day, onDate: `2026-12-${day}`, startsAt: `2026-12-${day}T06:00:00Z`, endsAt: '', kind: 'class' as const, title: null, status,
  });
  const student = {
    studentCode: 'a', fullName: null, userId: null, totalSessions: 2, attendanceRate: 0, outOfRoomSeconds: 0, missed: null,
    counts: counts(0, 0, 2, 0, 0), sessions: [at('01', 'absent'), at('08', 'absent'), at('15', 'leave')],
  };
  assert.equal(frequentAbsences([student], Date.parse('2026-12-10T00:00:00Z'))[0]?.streak, 2);
  assert.equal(frequentAbsences([student], Date.parse('2026-12-16T00:00:00Z')).length, 0);
});
