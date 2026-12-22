import { plain, tidyLeaveText } from './leave-draft.js';

const LEAVE_TITLE = /^(?:(?:โรงพยาบาล|รพ\.|คลินิก)\S*\s+)?(?:แบบ(?:ฟอรม)?)?\s*(?:ใบ\s*รับรอง\s*แพทย|ใบรับรองการ(?:ตรวจ|เจ็บปวย)|ใบความเห็นแพทย|ใบลา(?!ออก)|จดหมายลา|หนังสือขอลา|คำรองขอลา|คำรองลา|(?:เรือง\s*[:：]?\s*)?ขอ(?:อนุญาต)?ลา|medical (?:certificate|report)|doctor'?s? note|sick leave)/i;
const OTHER_TITLE = /^(?:ใบเสร็จ|ใบแจงหนี|ใบแจงคา|ใบสำคัญรับเงิน|ใบนัด|บัตรนัด|ใบสังยา|ใบแสดงผล|ผลการเรียน|ใบระเบียน|ใบรับรองผล|ประกาศ|ตารางเรียน|บัตรประจำตัว|receipt|invoice|tax invoice|appointment|transcript|prescription|official student)/i;
const LEAVE_WORDS = /หยุดพัก|พักรักษาตัว|พักฟืน|พักผอนรักษา|ขอลา|ลาปวย|ลากิจ|ลาเรียน|หยุดเรียน|หยุดงาน|should rest|needs? rest|rest for|sick leave|unfit for/i;

export const NOT_LEAVE = 'เอกสารนี้ไม่เหมือนใบรับรองแพทย์หรือใบลา กรุณาตรวจว่าแนบถูกไฟล์';
export const NAME_MISSING = 'ไม่พบชื่อหรือรหัสนักศึกษาของผู้ส่งในเอกสาร กรุณาตรวจว่าแนบถูกใบ ถ้ารูปไม่ชัดให้ถ่ายใหม่';

const key = (text: string) => plain(text).toLowerCase().replace(/[^a-z0-9\u0E00-\u0E7F]/g, '');

// มีคำนี้อยู่ในข้อความไหม ยอมให้ OCR อ่านผิดได้ราว 1 ใน 5 ตัวอักษร
function contains(text: string, word: string): boolean {
  if (text.includes(word)) return true;
  const allowed = Math.floor(word.length / 5);
  if (!allowed) return false;
  let row = Array.from({ length: word.length + 1 }, (_, i) => i);
  for (const char of text) {
    const next = [0];
    for (let j = 1; j <= word.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (char === word[j - 1] ? 0 : 1));
    if (next[word.length] <= allowed) return true;
    row = next;
  }
  return false;
}

// เตือนอย่างเดียว ไม่ปฏิเสธ เพราะ OCR อ่านพลาดได้และหลักฐานลากิจมีหลายแบบ
export function checkLeaveDocument(text: string, student: { studentId: string | null; fullName: string | null }): string[] {
  const tidy = tidyLeaveText(text);
  if (!tidy.trim()) return [];
  const lines = plain(tidy).split('\n').map((line) => line.replace(/^[\s#*|:.\-–]+/, '').trim()).filter(Boolean);
  const warnings: string[] = [];
  // ใบเสร็จมีรายการ "ใบรับรองแพทย์ 100 บาท" ไม่ใช่ชื่อเอกสาร จึงดูว่าชื่อเอกสารแบบไหนมาก่อน
  const title = lines.findIndex((line) => LEAVE_TITLE.test(line) && !/บาท|\d\.\d{2}$/.test(line));
  const other = lines.slice(0, 8).findIndex((line) => OTHER_TITLE.test(line));
  const isOther = other >= 0 && (title < 0 || other < title);
  if (isOther || (title < 0 && !LEAVE_WORDS.test(lines.join(' ')))) warnings.push(NOT_LEAVE);

  const body = key(tidy);
  const hasId = !!student.studentId && body.includes(student.studentId);
  const names = (student.fullName ?? '').trim().replace(/^(?:นาย|นางสาว|นาง|น\.ส\.|mr\.?|mrs\.?|miss|ms\.?)\s*/i, '').split(/\s+/).map(key).filter(Boolean);
  // ใบภาษาอังกฤษกับชื่อบัญชีภาษาไทยเทียบกันไม่ได้ ไม่เตือน
  const thai = (value: string) => /[\u0E00-\u0E7F]/.test(value);
  const thaiLetters = (body.match(/[\u0E00-\u0E7F]/g) ?? []).length;
  const sameScript = names.length > 0 && (thai(names.join('')) ? thaiLetters >= body.length / 5 : /[a-z]{20}/.test(body.replace(/[^a-z]/g, '')) && thaiLetters < body.length / 2);
  if (!hasId && sameScript && !names.every((name) => contains(body, name))) warnings.push(NAME_MISSING);
  return warnings;
}
