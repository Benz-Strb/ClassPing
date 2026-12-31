import { expect, it, vi } from 'vitest';
import { formatLeaveSession } from './leave';
import { MESSAGES } from './messages';
import { createTranslate } from './translate';

vi.mock('./api', () => ({ apiFetch: vi.fn(), apiGet: vi.fn() }));
vi.mock('expo-file-system', () => ({ File: class {} }));

const THAI = /[\u0e00-\u0e7f]/;
const translate = createTranslate(MESSAGES);

it.each([
  ['วันพฤหัสบดีที่ 24 ธันวาคม', 'Thursday 24 December', '12月24日 周四'],
  ['พฤหัส 24 ธ.ค.', 'Thu 24 Dec', '12月24日 周四'],
  ['พฤ. 24 ธ.ค.', 'Thu 24 Dec', '12月24日 周四'],
  ['24 ธ.ค. 2569', '24 Dec 2026', '2026年12月24日'],
  ['28 พ.ย. – 5 ธ.ค. 2569', '28 Nov – 5 Dec 2026', '11月28日 – 2026年12月5日'],
  ['12–18 ธ.ค. 2569', '12–18 Dec 2026', '2026年12月12–18日'],
  ['วันจันทร์', 'Monday', '周一'],
  ['อีก 1 วิชาวันเวลาไม่ครบ แก้ได้ที่หน้าบัญชี', '1 more course without a full day or time. Fix it on the Account page.', '还有 1 门课程缺少星期或时间，可在“账号”页修改'],
  ['3 วิชา, 1 ช่วงเรียน', '3 courses, 1 time slot', '3 门课程，1 个时段'],
  ['CS101 กลุ่ม 01', 'CS101 Section 01', 'CS101 01 班'],
  ['กลุ่ม 01, จากตารางที่อัปโหลด', 'Section 01, from your uploaded schedule', '01 班，来自上传的课表'],
  ['วันเริ่มลา: วันที่ต้องเป็นรูปแบบ ปปปป-ดด-วว เช่น 2569-11-07', 'Leave starts: The date must be YYYY-MM-DD, for example 2026-11-07', '请假开始日：日期格式须为 YYYY-MM-DD，例如 2026-11-07'],
])('%s', (thai, en, zh) => {
  expect(translate(thai, 'th')).toBe(thai);
  expect(translate(thai, 'en')).toBe(en);
  expect(translate(thai, 'zh')).toBe(zh);
});

it('คาบที่ขอลาแปลคำของระบบ แต่ชื่อวิชาคงเดิม', () => {
  const text = formatLeaveSession({
    courseCode: 'CS101', section: '01', courseName: 'การเขียนโปรแกรม', roomName: '593', cancelled: true,
    onDate: '2026-12-24', startsAt: '2026-12-24T03:00:00Z',
  } as Parameters<typeof formatLeaveSession>[0]);
  expect(text).toContain('24 ธ.ค. 2569 10:00');
  const en = translate(text, 'en');
  expect(en).toContain('CS101 Section 01, การเขียนโปรแกรม\n24 Dec 2026');
  expect(en).toContain('Room 593\nThis session was deleted');
});

const slots = (text: string) => [...new Set(text.match(/\{\d+/g))].sort();

it('คำแปลครบทั้งสองภาษาและใช้ช่องเติมชุดเดียวกัน', () => {
  for (const [key, both] of Object.entries(MESSAGES)) for (const text of both) {
    expect(text.trim(), key).not.toBe('');
    expect(THAI.test(text), key).toBe(false);
    expect(slots(text), key).toEqual(slots(key));
  }
});

it('สะกดคำว่า เช็กชื่อ แบบเดียวกันทุกข้อความ', () => {
  expect(Object.keys(MESSAGES).filter((key) => key.includes('เช็ค'))).toEqual([]);
});

it('ช่วงวันที่และวันในประโยคแปลถูกวัน ข้อความเดิมที่ถามซ้ำได้คำตอบเดิม', () => {
  for (let round = 0; round < 2; round += 1) {
    expect(translate('วันอาทิตย์', 'en')).toBe('Sunday');
    expect(translate('อา. 27 ธ.ค.', 'en')).toBe('Sun 27 Dec');
    expect(translate('วันเสาร์ที่ 26 ธันวาคม', 'zh')).toBe('12月26日 周六');
  }
});

it('ชื่อวิชาที่มีจุดคั่นไม่ถูกจับไปรวมกับข้อความของระบบ', () => {
  const shown = translate('ห้อง 593 · CS101', 'en');
  expect(shown).toBe('Room 593 · CS101');
});
