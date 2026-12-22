import { describe, expect, it } from 'vitest';
import { checkLeaveDocument, NAME_MISSING, NOT_LEAVE } from './leave-check.js';

const student = { studentId: '66000001', fullName: 'สมมติ ตัวอย่าง' };
const check = (text: string, who = student) => checkLeaveDocument(text, who);

describe('checkLeaveDocument', () => {
  it.each([
    'ใบรับรองแพทย์\nชื่อ สมมติ ตัวอย่าง\nควรหยุดพัก 1 วัน',
    'โรงพยาบาลทดสอบ ใบรับรองแพทย์\nนายสมมติ ตัวอย่าง',
    'คำร้องลาเรียน\nรหัสนักศึกษา 66000001',
    'แบบใบลาป่วย ลาคลอดบุตร ลากิจส่วนตัว\nรหัส ๖๖๐๐๐๐๐๑',
    'ใบรับรองแพทย์\nนาย สมมต ตัวอยาง',
    '',
  ])('ไม่เตือนใบลาของผู้ส่ง: %s', (text) => expect(check(text)).toEqual([]));

  it.each([
    'โรงพยาบาลทดสอบ\nใบเสร็จรับเงิน\nสมมติ ตัวอย่าง\nใบรับรองแพทย์ 100 บาท',
    'ใบนัดตรวจ\nสมมติ ตัวอย่าง',
    'ใบแสดงผลการเรียน\n66000001',
    'ใบลาออก\nสมมติ ตัวอย่าง',
  ])('เตือนเมื่อเป็นเอกสารอื่น: %s', (text) => expect(check(text)).toEqual([NOT_LEAVE]));

  it('เตือนเมื่อเป็นใบของคนอื่น', () => {
    expect(check('ใบรับรองแพทย์\nชื่อผู้ป่วย มานะ รักเรียน\nควรหยุดพัก 1 วัน')).toEqual([NAME_MISSING]);
  });

  it('ใบภาษาอังกฤษเทียบกับชื่อไทยไม่ได้ จึงไม่เตือนเรื่องชื่อ แต่เทียบได้ถ้าชื่อเป็นอังกฤษ', () => {
    const text = 'MEDICAL CERTIFICATE\nPatient name: Mr. Example Person\nThe patient should rest for 2 days';
    expect(check(text)).toEqual([]);
    expect(check(text, { studentId: null as never, fullName: 'Example Person' })).toEqual([]);
    expect(check(text, { studentId: null as never, fullName: 'Somebody Different' })).toEqual([NAME_MISSING]);
  });
});
