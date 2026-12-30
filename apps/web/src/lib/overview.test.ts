import { describe, expect, it } from 'vitest';
import { cameraState, type Camera } from './admin.ts';
import { buildOverview, roomHours, toCsv } from './overview.ts';
import type { ReportData, SessionSummary } from './reports.ts';
import type { Course, Schedule } from './types.ts';

const course = (id: string) => ({ id, code: id, name: id, section: null, teacherId: 't' }) as Course;
const session = (onDate: string, present: number, late: number, absent: number, pending = 0) => ({
  sessionId: onDate, onDate, startsAt: `${onDate}T02:00:00Z`,
  counts: { present, late, absent, leave: 0, pending, total: present + late + absent + pending },
}) as SessionSummary;
const report = (...sessions: SessionSummary[]) => ({ sessions }) as ReportData;

describe('buildOverview', () => {
  const courses = [course('A'), course('B'), course('C')];
  const reports = { A: report(session('2026-12-01', 9, 1, 0), session('2026-12-15', 8, 0, 2)), B: report(session('2026-12-15', 5, 0, 5)), C: null };

  it('รวมทุกวิชาเป็นรายสัปดาห์ วิชาที่ขาดและสายมากขึ้นก่อน', () => {
    const result = buildOverview(courses, reports, '', null);
    expect(result.sessions).toBe(3);
    expect(result.weeks.map((week) => [week.week, week.sessions])).toEqual([['2026-11-30', 1], ['2026-12-14', 2]]);
    expect(result.courses.map((item) => item.course.id)).toEqual(['B', 'A']);
  });

  it('มาสายนับเป็นปัญหาเหมือนขาด', () => {
    const result = buildOverview([course('A'), course('B')], { A: report(session('2026-12-01', 8, 0, 2)), B: report(session('2026-12-01', 5, 4, 1)) }, '', null);
    expect(result.courses.map((item) => item.course.id)).toEqual(['B', 'A']);
  });

  it('กรองตามวิชาและวันที่เริ่ม', () => {
    const result = buildOverview(courses, reports, 'A', '2026-12-07');
    expect(result.sessions).toBe(1);
    expect(result.counts.absent).toBe(2);
  });

  it('แยกตามวันและช่วงเวลาไทย คาบ 18:00 นับเป็นภาคค่ำ', () => {
    const at = (onDate: string, time: string) => ({ ...session(onDate, 1, 0, 0), startsAt: `${onDate}T${time}:00Z` });
    const result = buildOverview([course('A')], { A: report(at('2026-12-19', '02:00'), at('2026-12-19', '11:00'), at('2026-12-20', '10:59')) }, '', null);
    expect(result.slots.map((slot) => [slot.weekday, slot.period, slot.sessions])).toEqual([[6, 'morning', 1], [6, 'evening', 1], [0, 'afternoon', 1]]);
  });

  it('ขาดเรียนบ่อยนับเฉพาะคาบในช่วงที่เลือก', () => {
    const absent = (onDate: string) => ({ onDate, startsAt: `${onDate}T02:00:00Z`, status: 'absent' });
    const student = { studentCode: '1', fullName: null, counts: { absent: 3 }, sessions: ['2026-12-01', '2026-12-08', '2026-12-15'].map(absent) };
    const data = { A: { sessions: [], students: [student] } as unknown as ReportData };
    expect(buildOverview([course('A')], data, '', null).absences.map((item) => item.streak)).toEqual([3]);
    expect(buildOverview([course('A')], data, '', '2026-12-14').absences).toEqual([]);
    // ครั้งที่มาเรียนและครั้งก่อนช่วงที่เลือกไม่นับเป็นขาด
    const present = { ...absent('2026-12-10'), status: 'present' };
    const mixed = { ...student, sessions: [absent('2026-12-01'), absent('2026-12-08'), present, absent('2026-12-15'), absent('2026-12-17')] };
    const [found] = buildOverview([course('A')], { A: { sessions: [], students: [mixed] } as unknown as ReportData }, '', '2026-12-07').absences;
    expect([found.streak, found.absent]).toEqual([2, 3]);
  });

  it('วิชาที่มีแต่รอตรวจไม่ขึ้นในกราฟ', () => {
    expect(buildOverview([course('A')], { A: report(session('2026-12-01', 0, 0, 0, 3)) }, '', null).courses).toEqual([]);
  });
});

it('รวมชั่วโมงใช้ห้องจากตารางประจำ', () => {
  const slot = (roomId: string, startTime: string, endTime: string) => ({ roomId, roomName: roomId, startTime, endTime }) as Schedule;
  expect(roomHours([slot('1', '09:00', '10:30'), slot('2', '09:00', '12:00'), slot('1', '13:00', '14:00')]))
    .toEqual([{ roomId: '2', roomName: '2', hours: 3 }, { roomId: '1', roomName: '1', hours: 2.5 }]);
});

it('ข้อความใน CSV ไม่กลายเป็นสูตร', () => {
  expect(toCsv([['=1+1', 'ก "ข"', 5]])).toBe('\ufeff"\'=1+1","ก ""ข""",5');
});

it('บอกสถานะกล้องจากเวลาที่ติดต่อล่าสุด', () => {
  const now = Date.parse('2026-12-22T03:00:00Z');
  const camera = (lastSeenAt: string | null, hasToken = true) => ({ lastSeenAt, hasToken }) as Camera;
  expect(cameraState(camera('2026-12-22T02:58:00Z'), now)).toBe('online');
  expect(cameraState(camera('2026-12-22T02:00:00Z'), now)).toBe('offline');
  expect(cameraState(camera(null), now)).toBe('offline');
  expect(cameraState(camera(null, false), now)).toBe('unknown');
});

it('คาบล่วงหน้าและคาบที่ไม่มีผลไม่นับเป็นคาบที่มีผล', () => {
  const result = buildOverview([course('A')], { A: report(session('2026-12-15', 5, 0, 5), session('2026-12-16', 0, 0, 0), session('2026-12-30', 0, 0, 0)) }, '', null);
  expect(result.sessions).toBe(1);
  expect(result.courses[0].sessions).toBe(1);
  expect(result.weeks).toHaveLength(1);
});

it('ขาดบ่อยจากหลายวิชารวมกัน ขาดติดกันนานสุดขึ้นก่อน เท่ากันดูจำนวนขาดรวม', () => {
  const student = (studentCode: string, absent: number, ...statuses: string[]) => ({
    studentCode, fullName: null, counts: { absent },
    sessions: statuses.map((status, index) => ({ onDate: `2026-12-0${index + 1}`, startsAt: `2026-12-0${index + 1}T02:00:00Z`, status })),
  });
  const of = (...students: unknown[]) => ({ sessions: [], students }) as unknown as ReportData;
  const seen = buildOverview([course('A'), course('B'), course('C')], {
    A: of(student('สองรวมสอง', 2, 'absent', 'absent')),
    B: of(student('สามติด', 3, 'absent', 'absent', 'absent')),
    C: of(student('สองรวมสี่', 4, 'absent', 'absent', 'present', 'absent', 'absent')),
  }, '', null).absences;
  expect(seen.map((item) => [item.course.id, item.studentCode])).toEqual([['B', 'สามติด'], ['C', 'สองรวมสี่'], ['A', 'สองรวมสอง']]);
});

it('วันจันทร์ที่เริ่มนับรวมด้วย และเที่ยงตรงเป็นภาคบ่าย', () => {
  const noon = { ...session('2026-12-07', 1, 0, 0), startsAt: '2026-12-07T05:00:00Z' };
  const result = buildOverview([course('A')], { A: report(noon) }, '', '2026-12-07');
  expect(result.slots.map((slot) => [slot.weekday, slot.period])).toEqual([[1, 'afternoon']]);
});

it('วิชาที่รอตรวจเยอะ คิดสัดส่วนขาดจากคนที่ตัดสินแล้ว', () => {
  const data = { A: report(session('2026-12-01', 1, 0, 1, 8)), B: report(session('2026-12-01', 6, 0, 4)) };
  expect(buildOverview([course('A'), course('B')], data, '', null).courses.map((item) => item.course.id)).toEqual(['A', 'B']);
});
