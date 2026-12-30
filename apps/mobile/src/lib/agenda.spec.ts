import { expect, it } from 'vitest';
import { buildAgenda, clock, dayOf, daysFrom, duration, featuredItem, longDate, monthTitle, monthWeeks, shortDate, weekOf } from './agenda';
import { MESSAGES } from './messages';
import type { TimetableEntry } from './timetable-grid';
import { createTranslate } from './translate';
import type { StudentStudies } from './types';

const at = (time: string, date = '2026-12-24') => `${date}T${time}:00+07:00`;
const session = (id: string, courseId: string, from: string, to: string, date = '2026-12-24') =>
  ({ id, courseId, kind: 'class' as const, title: null, onDate: date, startsAt: at(from, date), endsAt: at(to, date), roomName: '593' });
const studies: StudentStudies = {
  from: '2026-12-24', to: '2026-12-30',
  courses: [{ id: 'c1', code: 'CE360', name: 'ซอฟต์แวร์', section: '001' }, { id: 'c2', code: 'CE401', name: 'โครงงาน', section: null }],
  sessions: [session('s2', 'c2', '13:00', '16:00'), session('s1', 'c1', '09:00', '12:00')],
};
const row = (part: Partial<TimetableEntry>): TimetableEntry =>
  ({ courseCode: 'GE101', courseName: 'อังกฤษ', section: '002', roomName: '', teacherName: '', weekday: 5, startTime: '09:00', endTime: '12:00', ...part });
const now = (time: string) => Date.parse(at(time));

it('เรียงคาบตามเวลาและเวลาเป็นเวลาไทย', () => {
  const items = buildAgenda(studies, []);
  expect(items.map((item) => item.key)).toEqual(['s1', 's2']);
  expect(clock(items[0].start)).toBe('09:00');
});

it('วิชาจากตารางที่อัปโหลดลงวันที่ตรงกับวันในสัปดาห์', () => {
  const items = buildAgenda(studies, [row({}), row({ courseCode: 'GE102', weekday: 3, roomName: '201' })]);
  expect(items.slice(2).map((item) => [item.code, item.onDate, item.room])).toEqual([['GE101', '2026-12-25', null], ['GE102', '2026-12-30', '201']]);
});

it('วิชาจากตารางที่อัปโหลดขึ้นทุกครั้งที่ตรงวัน ทั้งที่ผ่านไปแล้วและสัปดาห์หน้า', () => {
  const items = buildAgenda({ ...studies, from: '2026-12-20', to: '2026-12-30', sessions: [] }, [row({ weekday: 1 }), row({ courseCode: 'GE102', weekday: 5 })]);
  expect(items.map((item) => item.onDate)).toEqual(['2026-12-21', '2026-12-25', '2026-12-28']);
  expect(new Set(items.map((item) => item.key)).size).toBe(3);
});

it('สัปดาห์เริ่มวันอาทิตย์และเปลี่ยนทั้งแถวเมื่อขึ้นวันอาทิตย์ใหม่', () => {
  expect(weekOf('2026-12-24')).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26']);
  expect(weekOf('2026-12-26')[0]).toBe('2026-12-20');
  expect(weekOf('2026-12-27')[0]).toBe('2026-12-27');
  expect(weekOf('2027-01-01')[0]).toBe('2026-12-27');
});

it('ไม่แสดงซ้ำเมื่อวิชานั้นมีในระบบแล้ว', () => {
  const same = [row({ courseCode: 'CE360', section: '001', weekday: 4 }), row({ courseCode: 'CE401', section: '009', weekday: 4, startTime: '13:00', endTime: '16:00' })];
  expect(buildAgenda(studies, same)).toHaveLength(2);
});

it.each([[{ weekday: null }], [{ startTime: '' }], [{ startTime: '12:00', endTime: '09:00' }]])('ข้ามแถวที่วันหรือเวลาใช้ไม่ได้ %j', (part) => {
  expect(buildAgenda(studies, [row(part)])).toHaveLength(2);
});

it.each([['08:00', 's1'], ['09:00', 's1'], ['11:59', 's1'], ['12:00', 's2'], ['15:00', 's2'], ['16:00', undefined]])('เวลา %s คาบเด่นคือ %s', (time, key) => {
  expect(featuredItem(buildAgenda(studies, []), now(time))?.key).toBe(key);
});

it('วันนี้เรียนครบแล้ว คาบถัดไปเป็นของวันอื่น', () => {
  const later = { ...studies, sessions: [...studies.sessions, session('s3', 'c1', '09:00', '12:00', '2026-12-27')] };
  expect(featuredItem(buildAgenda(later, []), now('18:00'))?.onDate).toBe('2026-12-27');
});

it.each([[1, '1 นาที'], [59 * 60_000, '59 นาที'], [60 * 60_000, '1 ชม.'], [85 * 60_000, '1 ชม. 25 นาที']])('ระยะเวลา %i', (ms, text) => {
  expect(duration(ms)).toBe(text);
});

it('วันข้ามเดือนข้ามปี', () => {
  expect(daysFrom('2026-12-29').at(-1)).toBe('2027-01-04');
  expect(longDate('2027-01-04')).toBe('วันจันทร์ที่ 4 มกราคม');
});

it('วันที่แปลได้ทุกภาษา', () => {
  const translate = createTranslate(MESSAGES);
  expect(translate(longDate('2026-12-24'), 'en')).toBe('Thursday 24 December');
  expect(translate(longDate('2026-12-24'), 'zh')).toBe('12月24日 周四');
});

it.each([
  [25, 'in 25 min', '25 分钟后', '25 min left', '还剩 25 分钟'],
  [120, 'in 2 hr', '2 小时后', '2 hr left', '还剩 2 小时'],
  [110, 'in 1 hr 50 min', '1 小时 50 分钟后', '1 hr 50 min left', '还剩 1 小时 50 分钟'],
])('แปลเวลาที่เหลือ %i นาที', (minutes, inEn, inZh, leftEn, leftZh) => {
  const translate = createTranslate(MESSAGES);
  const text = duration(minutes * 60_000);
  expect([translate(`อีก ${text}`, 'en'), translate(`อีก ${text}`, 'zh')]).toEqual([inEn, inZh]);
  expect([translate(`เหลืออีก ${text}`, 'en'), translate(`เหลืออีก ${text}`, 'zh')]).toEqual([leftEn, leftZh]);
});

it('ปฏิทินเดือนเริ่มวันอาทิตย์และมีครบทุกวัน', () => {
  const weeks = monthWeeks('2026-12');
  expect(weeks[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  expect(weeks.every(week => week.length === 7)).toBe(true);
  expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  expect(monthWeeks('2026-02')).toHaveLength(4);
  expect(monthWeeks('2028-02').flat().filter(Boolean).at(-1)).toBe('2028-02-29');
  expect(monthTitle('2026-12')).toBe('ธันวาคม 2569');
  expect(createTranslate(MESSAGES)(monthTitle('2026-12'), 'en')).toBe('December 2026');
});

it('รหัสวิชาเขียนต่างกันแค่ช่องว่างหรือตัวเล็กใหญ่ก็เป็นวิชาเดียวกัน ไม่ขึ้นซ้ำ', () => {
  const other = [row({ courseCode: 'ce 360', section: '009', weekday: 4 })];
  expect(buildAgenda(studies, other).map((item) => item.key)).toEqual(['s1', 's2']);
});

it('คาบเย็นและวันเสาร์อาทิตย์ขึ้นถูกวัน', () => {
  const items = buildAgenda({ ...studies, from: '2026-12-20', to: '2026-12-26', sessions: [] },
    [row({ weekday: 0, startTime: '18:00', endTime: '21:00' }), row({ courseCode: 'GE102', weekday: 6, startTime: '08:00', endTime: '17:00' })]);
  expect(items.map((item) => [item.onDate, clock(item.start), clock(item.end)])).toEqual([['2026-12-20', '18:00', '21:00'], ['2026-12-26', '08:00', '17:00']]);
});

it('แถวที่วันหรือเวลาใช้ไม่ได้ไม่ขึ้นในตาราง', () => {
  const broken = [row({ weekday: null }), row({ startTime: '' }), row({ startTime: '9:00' }), row({ startTime: '12:00', endTime: '09:00' })];
  expect(buildAgenda({ ...studies, sessions: [] }, broken)).toEqual([]);
});

it('คาบต่อกันพอดี เลิกคาบแรกแล้วเป็นคาบถัดไปทันที', () => {
  const items = buildAgenda({ ...studies, sessions: [session('a', 'c1', '09:00', '12:00'), session('b', 'c2', '12:00', '15:00')] }, []);
  expect(featuredItem(items, now('11:59'))?.key).toBe('a');
  expect(featuredItem(items, now('12:00'))?.key).toBe('b');
  expect(featuredItem(items, now('15:00'))).toBeNull();
});

it('วันที่แบบสั้นและแบบเต็มตรงเดือน', () => {
  expect([shortDate('2027-01-04'), shortDate('2026-12-24')]).toEqual(['จ. 4 ม.ค.', 'พฤ. 24 ธ.ค.']);
  expect(longDate('2027-01-04')).toBe('วันจันทร์ที่ 4 มกราคม');
});

it('เวลาที่กล้องเห็นขึ้นเฉพาะตอนมาเรียนหรือมาสาย', () => {
  const seen = (status: string, firstSeenAt: string | null) => {
    const sessions = [{ ...session('s1', 'c1', '09:00', '12:00'), attendance: { status, firstSeenAt } }] as StudentStudies['sessions'];
    return buildAgenda({ ...studies, sessions }, [])[0].result;
  };
  expect(seen('present', at('09:05'))).toEqual({ status: 'present', at: '09:05' });
  expect(seen('late', at('09:20'))).toEqual({ status: 'late', at: '09:20' });
  expect(seen('leave', at('09:05'))).toEqual({ status: 'leave', at: null });
  expect(seen('present', null)).toEqual({ status: 'present', at: null });
});

it('คาบบอกชื่อวิชา กลุ่ม และห้องครบ คาบที่หาวิชาไม่เจอปล่อยว่าง ไม่พัง', () => {
  const lost = { ...studies, sessions: [...studies.sessions, session('s3', 'หายไป', '17:00', '18:00')] };
  const seen = buildAgenda(lost, [row({ weekday: 4, startTime: '19:00', endTime: '20:00', roomName: '201' }), row({ courseCode: 'GE102', section: '', weekday: 4, startTime: '20:00', endTime: '21:00' })]);
  expect(seen.map(({ code, name, section, room }) => [code, name, section, room])).toEqual([
    ['CE360', 'ซอฟต์แวร์', '001', '593'], ['CE401', 'โครงงาน', null, '593'], ['', '', null, '593'], ['GE101', 'อังกฤษ', '002', '201'], ['GE102', 'อังกฤษ', null, null],
  ]);
});

it('วิชาเดียวกันขึ้นสองคาบในวันเดียวได้ ซ่อนเฉพาะเวลาที่ทับกับคาบในระบบ', () => {
  const same = (startTime: string, endTime: string) => buildAgenda(studies, [row({ courseCode: 'CE360', section: '009', weekday: 4, startTime, endTime })]).length;
  expect([same('08:00', '09:00'), same('12:00', '13:00'), same('17:00', '19:00')]).toEqual([3, 3, 3]);
  expect([same('08:00', '09:01'), same('11:59', '13:00'), same('10:00', '11:00'), same('08:00', '13:00')]).toEqual([2, 2, 2, 2]);
  // คนละวิชาเวลาเดียวกันขึ้นทั้งคู่
  expect(buildAgenda(studies, [row({ weekday: 4 })])).toHaveLength(3);
});

it('เริ่มพร้อมกัน คาบที่เลิกก่อนขึ้นก่อน และคาบที่เวลาเริ่มเท่าเวลาเลิกไม่ขึ้น', () => {
  const items = buildAgenda({ ...studies, sessions: [session('ยาว', 'c1', '09:00', '16:00'), session('สั้น', 'c2', '09:00', '10:00')] }, [row({ startTime: '09:00', endTime: '09:00' })]);
  expect(items.map((item) => item.key)).toEqual(['สั้น', 'ยาว']);
});

it('วันนับตามเวลาไทย หลังเที่ยงคืนเป็นวันใหม่', () => {
  expect([dayOf(Date.parse(at('00:00'))), dayOf(Date.parse(at('23:59')))]).toEqual(['2026-12-24', '2026-12-24']);
});
