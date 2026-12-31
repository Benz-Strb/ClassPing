import { noticeText, type NoticeData } from './notice-text.js';

const slot = { date: '2027-01-08', start: '09:00', end: '12:00', room: '593' };
const all = (data: NoticeData) =>
  (['th', 'en', 'zh'] as const).map((lang) => Object.values(noticeText(data, lang)).join(' / '));

it('เช็กชื่อแล้ว', () => {
  const base = { kind: 'checkin', code: 'CE360', time: '09:02' } as const;
  expect(all({ ...base, exam: false, late: false })).toEqual([
    'เช็กชื่อแล้ว / CE360 เข้าเรียน 09:02 น.',
    'Checked in / CE360 at 09:02',
    '已签到 / CE360 09:02 到课',
  ]);
  expect(all({ ...base, exam: false, late: true })).toEqual([
    'เช็กชื่อแล้ว / CE360 เข้าเรียน 09:02 น. สาย',
    'Checked in / CE360 at 09:02, late',
    '已签到 / CE360 09:02 到课，迟到',
  ]);
  expect(all({ ...base, exam: true, late: false })).toEqual([
    'เช็กชื่อแล้ว / CE360 เข้าสอบ 09:02 น.',
    'Checked in / CE360 exam at 09:02',
    '已签到 / CE360 09:02 到考',
  ]);
});

it('ใบลาไม่บอกผลบนหน้าจอล็อก', () => {
  expect(all({ kind: 'leave', codes: ['CE360', 'CE361'] })).toEqual([
    'ผลใบลาออกแล้ว / CE360, CE361 แตะเพื่อดูผล',
    'Leave request reviewed / CE360, CE361 Tap to see the result',
    '请假已审核 / CE360, CE361 点击查看结果',
  ]);
});

it('คาบเปลี่ยน', () => {
  const change = (kind: 'cancelled' | 'back' | 'time' | 'room' | 'both') =>
    all({ kind: 'class', code: 'CE360', change: kind, slot });
  expect(change('cancelled')).toEqual([
    'CE360 งดเรียน / ศุกร์ 8 ม.ค. 09:00',
    'CE360 class cancelled / Fri 8 Jan 09:00',
    'CE360 停课 / 1月8日 周五 09:00',
  ]);
  expect(change('room')).toEqual([
    'CE360 ย้ายห้อง / ศุกร์ 8 ม.ค. 09:00–12:00 ห้อง 593',
    'CE360 room changed / Fri 8 Jan 09:00–12:00 Room 593',
    'CE360 更换教室 / 1月8日 周五 09:00–12:00 593 教室',
  ]);
  expect(change('time')[0]).toBe('CE360 เปลี่ยนเวลาเรียน / ศุกร์ 8 ม.ค. 09:00–12:00 ห้อง 593');
  expect(change('both')[0]).toBe('CE360 เปลี่ยนเวลาและห้อง / ศุกร์ 8 ม.ค. 09:00–12:00 ห้อง 593');
  expect(change('back')[0]).toBe('CE360 เรียนตามเดิม / ศุกร์ 8 ม.ค. 09:00–12:00 ห้อง 593');
});

it('สอบ และพรุ่งนี้สอบ', () => {
  const exam = { kind: 'exam', code: 'CE360', title: 'สอบกลางภาค', slot } as const;
  expect(all({ ...exam, change: 'new' })).toEqual([
    'CE360 มีสอบ / สอบกลางภาค ศุกร์ 8 ม.ค. 09:00–12:00 ห้อง 593',
    'CE360 exam scheduled / สอบกลางภาค Fri 8 Jan 09:00–12:00 Room 593',
    'CE360 有考试 / สอบกลางภาค 1月8日 周五 09:00–12:00 593 教室',
  ]);
  expect(all({ ...exam, change: 'moved' })[0]).toBe('CE360 เปลี่ยนกำหนดสอบ / สอบกลางภาค ศุกร์ 8 ม.ค. 09:00–12:00 ห้อง 593');
  expect(all({ ...exam, change: 'cancelled' })[0]).toBe('CE360 ยกเลิกสอบ / สอบกลางภาค ศุกร์ 8 ม.ค. 09:00');
  expect(all({ kind: 'exam_tomorrow', code: 'CE360', title: 'สอบกลางภาค', slot })).toEqual([
    'พรุ่งนี้สอบ CE360 / สอบกลางภาค ศุกร์ 8 ม.ค. 09:00–12:00 ห้อง 593',
    'CE360 exam tomorrow / สอบกลางภาค Fri 8 Jan 09:00–12:00 Room 593',
    '明天考试 CE360 / สอบกลางภาค 1月8日 周五 09:00–12:00 593 教室',
  ]);
});

it('ชื่อห้องที่ไม่ใช่เลขใช้ตามเดิม ไม่มีห้องก็ไม่ใส่', () => {
  const body = (room: string) => noticeText({ kind: 'class', code: 'CE360', change: 'room', slot: { ...slot, room } }, 'th').body;
  expect(body('ห้องทดลอง 1')).toBe('ศุกร์ 8 ม.ค. 09:00–12:00 ห้องทดลอง 1');
  expect(body('')).toBe('ศุกร์ 8 ม.ค. 09:00–12:00');
});
