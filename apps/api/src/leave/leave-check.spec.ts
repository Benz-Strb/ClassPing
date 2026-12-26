import { describe, expect, it } from 'vitest';
import { checkLeaveDates, checkLeaveDocument, checkLeaveName, NAME_MISSING, NAME_UNCHECKED, nameMismatchMessage, NOT_LEAVE, readDocumentName } from './leave-check.js';

const student = { studentId: '66000001', fullName: 'สมมติ ตัวอย่าง' };
const check = (text: string, who = student) => checkLeaveDocument(text, who);

describe('checkLeaveDocument', () => {
  it.each([
    'ใบรับรองแพทย์\nชื่อ สมมติ ตัวอย่าง\nควรหยุดพัก 1 วัน',
    'โรงพยาบาลทดสอบ ใบรับรองแพทย์\nนายสมมติ ตัวอย่าง',
    'คำร้องลาเรียน\nรหัสนักศึกษา 66000001',
    'แบบใบลาป่วย ลาคลอดบุตร ลากิจส่วนตัว\nรหัส ๖๖๐๐๐๐๐๑',
    'ใบรับรองแพทย์\nนาย สมมต ตัวอยาง',
    'บันทึกข้อความ\nเรื่อง ขอความอนุเคราะห์ให้นักศึกษาเข้าร่วมการแข่งขัน\nนายสมมติ ตัวอย่าง',
    'บันทึกข้อความ\nเรื่อง ขออนุญาตนำนักศึกษาไปศึกษาดูงาน\nนายสมมติ ตัวอย่าง',
    '',
  ])('ไม่เตือนใบลาของผู้ส่ง: %s', (text) => expect(check(text)).toEqual([]));

  it.each([
    'โรงพยาบาลทดสอบ\nใบเสร็จรับเงิน\nสมมติ ตัวอย่าง\nใบรับรองแพทย์ 100 บาท',
    'ใบนัดตรวจ\nสมมติ ตัวอย่าง',
    'ใบแสดงผลการเรียน\n66000001',
    'ใบลาออก\nสมมติ ตัวอย่าง',
    'บันทึกข้อความ\nเรื่อง ขอความอนุเคราะห์ใช้ห้องประชุม\nสมมติ ตัวอย่าง',
  ])('เตือนเมื่อเป็นเอกสารอื่น: %s', (text) => expect(check(text)).toEqual([NOT_LEAVE]));

  it('เตือนเมื่อเป็นใบของคนอื่น', () => {
    expect(check('ใบรับรองแพทย์\nชื่อผู้ป่วย มานะ รักเรียน\nควรหยุดพัก 1 วัน')).toEqual([NAME_MISSING]);
  });

  it('ใบภาษาอังกฤษเทียบกับชื่อไทยไม่ได้ บอกให้อาจารย์ตรวจเอง แต่เทียบได้ถ้าชื่อเป็นอังกฤษ', () => {
    const text = 'MEDICAL CERTIFICATE\nPatient name: Mr. Example Person\nThe patient should rest for 2 days';
    expect(check(text)).toEqual([NAME_UNCHECKED]);
    expect(check(text, { studentId: null as never, fullName: 'Example Person' })).toEqual([]);
    expect(check(text, { studentId: null as never, fullName: 'Somebody Different' })).toEqual([NAME_MISSING]);
  });
});

describe('checkLeaveName', () => {
  it.each([
    ['ชื่อตรง', 'ใบรับรองแพทย์\nนายสมมติ ตัวอย่าง', 'match'],
    ['รหัสตรงแม้อ่านชื่อผิด', 'ใบลาป่วย\nสมxx ตัว\n66000001', 'match'],
    ['นามสกุลเดียวกันแต่คนละชื่อ', 'ใบรับรองแพทย์\nนางสาวกานดา ตัวอย่าง', 'mismatch'],
    ['ชื่อเดียวกันแต่คนละนามสกุล', 'ใบรับรองแพทย์\nนายสมมติ รักเรียน', 'mismatch'],
    ['ไม่มีชื่อเลย', 'ใบลาป่วย มีไข้สูง ขอลาหยุดเรียน', 'mismatch'],
    ['อ่านไม่ได้ข้อความ', '', 'unknown'],
    ['ใบภาษาอังกฤษ', 'MEDICAL CERTIFICATE\nPatient name: Mr. Example Person should rest', 'unknown'],
  ])('%s', (_, text, expected) => expect(checkLeaveName(text, student)).toBe(expected));

  it('ชื่อกลางไม่อยู่ในเอกสาร และสระอำที่พิมพ์แยกตัว ยังถือว่าตรง', () => {
    expect(checkLeaveName('นายสมมติ ตัวอย่าง', { studentId: '1', fullName: 'สมมติ กลาง ตัวอย่าง' })).toBe('match');
    expect(checkLeaveName('ใบลา นางสาวอําพร ดีงาม', { studentId: '1', fullName: 'อำพร ดีงาม' })).toBe('match');
  });

  it('ไม่มีชื่อในบัญชี เทียบไม่ได้', () => {
    expect(checkLeaveName('ใบลา นายสมมติ ตัวอย่าง', { studentId: '1', fullName: null })).toBe('unknown');
  });
});

describe('readDocumentName', () => {
  it.each([
    ['ใบรับรองแพทย์\nข้าพเจ้า นายแพทย์สมหมาย รักษาดี\nได้ตรวจ นายมานะ รักเรียน แล้ว', 'มานะ รักเรียน'],
    ['ชื่อผู้ป่วย : นางสาวกานดา ใจงาม อายุ 20 ปี\nแพทย์ นายสมหมาย รักษาดี', 'กานดา ใจงาม'],
    ['ชื่อ-สกุล มานะ รักเรียน', 'มานะ รักเรียน'],
    ['Patient name: Mr. Example Person', 'Example Person'],
    ['ชื่อสถานพยาบาล โรงพยาบาลทดสอบ จังหวัดตัวอย่าง', null],
    ['ข้าพเจ้า มานะ รักเรียน รหัส 66000002', 'มานะ รักเรียน'],
    ['ข้าพเจ้า ขอลาป่วย เนื่องจากมีไข้', null],
    ['ใบลาป่วย', null],
  ])('%s', (text, expected) => expect(readDocumentName(text)).toBe(expected));

  it('ข้อความบอกทั้งสองชื่อ หรือบอกว่าไม่พบชื่อ', () => {
    expect(nameMismatchMessage('นายมานะ รักเรียน', student)).toContain('“มานะ รักเรียน” ไม่ตรงกับชื่อบัญชี “สมมติ ตัวอย่าง”');
    expect(nameMismatchMessage('ใบลาป่วย', student)).toContain('ไม่พบชื่อ “สมมติ ตัวอย่าง”');
  });
});

describe('checkLeaveDates', () => {
  const at = '2026-12-25T03:00:00Z';
  const none = { facility: '', documentDate: '', leaveStartDate: '', leaveEndDate: '' };
  const cert = 'ใบรับรองแพทย์\nวันที่ 25 ธันวาคม 2569\nควรหยุดพัก ตั้งแต่วันที่ 25 ธันวาคม 2569 ถึงวันที่ 27 ธันวาคม 2569';
  const oneDay = 'ใบลากิจ\nขอลากิจในวันที่ 25 ธันวาคม 2569';
  const warned = (days: string) => `วันลาในเอกสารคือ ${days} ไม่ตรงกับวันของคาบนี้ กรุณาตรวจเอกสาร`;

  it.each([
    [cert, '2026-12-25', null],
    [cert, '2026-12-27', null],
    [cert, '2026-12-28', '25–27 ธ.ค. 2569'],
    [cert, '2026-12-24', '25–27 ธ.ค. 2569'],
    [oneDay, '2026-12-25', null],
    [oneDay, '2026-12-28', '25 ธ.ค. 2569'],
    ['ใบรับรองแพทย์\nควรหยุดพัก ตั้งแต่วันที่ 30 ธันวาคม 2569 ถึงวันที่ 2 มกราคม 2570', '2027-01-03', '30 ธ.ค. 2569 – 2 ม.ค. 2570'],
    // ไม่บอกวันลา บอกแค่วันที่ออกเอกสาร เทียบไม่ได้
    ['ใบรับรองแพทย์\nวันที่ 25 ธันวาคม 2569', '2026-12-28', null],
  ])('%s กับคาบวันที่ %s', (text, onDate, days) => {
    expect(checkLeaveDates(text, none, onDate, at)).toBe(days && warned(days));
  });

  it('นักศึกษาแก้วันลาเองให้ตรงคาบ ยังเตือนตามที่อ่านได้จากเอกสาร', () => {
    const edited = { ...none, leaveStartDate: '2026-12-28', leaveEndDate: '2026-12-28' };
    expect(checkLeaveDates(oneDay, edited, '2026-12-28', at)).toBe(warned('25 ธ.ค. 2569'));
  });

  it('อ่านเอกสารไม่ออก ใช้วันลาที่นักศึกษากรอก', () => {
    expect(checkLeaveDates('', { ...none, leaveStartDate: '2026-12-25' }, '2026-12-28', at)).toBe(warned('25 ธ.ค. 2569'));
    expect(checkLeaveDates('', undefined, '2026-12-28', at)).toBeNull();
  });
});
