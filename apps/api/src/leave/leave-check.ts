import { type DocumentDetails, extractLeaveDraft, plain, shortMonths, STUDENT_REQUEST, tidyLeaveText } from './leave-draft.js';

const LEAVE_TITLE = /^(?:(?:โรงพยาบาล|รพ\.|คลินิก)\S*\s+)?(?:แบบ(?:ฟอรม)?)?\s*(?:ใบ\s*รับรอง\s*แพทย|ใบรับรองการ(?:ตรวจ|เจ็บปวย)|ใบความเห็นแพทย|ใบลา(?!ออก)|จดหมายลา|หนังสือขอลา|คำรองขอลา|คำรองลา|(?:เรือง\s*[:：]?\s*)?ขอ(?:อนุญาต)?ลา|medical (?:certificate|report)|doctor'?s? note|sick leave)/i;
const OTHER_TITLE = /^(?:ใบเสร็จ|ใบแจงหนี|ใบแจงคา|ใบสำคัญรับเงิน|ใบนัด|บัตรนัด|ใบสังยา|ใบแสดงผล|ผลการเรียน|ใบระเบียน|ใบรับรองผล|ประกาศ|ตารางเรียน|บัตรประจำตัว|receipt|invoice|tax invoice|appointment|transcript|prescription|official student)/i;
const LEAVE_WORDS = /หยุดพัก|พักรักษาตัว|พักฟืน|พักผอนรักษา|ขอลา|ลาปวย|ลากิจ|ลาเรียน|หยุดเรียน|หยุดงาน|should rest|needs? rest|rest for|sick leave|unfit for/i;

export const NOT_LEAVE = 'เอกสารนี้ไม่เหมือนใบรับรองแพทย์หรือใบลา กรุณาตรวจว่าแนบถูกไฟล์';
export const NAME_MISSING = 'ไม่พบชื่อหรือรหัสนักศึกษาของผู้ส่งในเอกสาร กรุณาตรวจว่าแนบถูกใบ ถ้ารูปไม่ชัดให้ถ่ายใหม่';
export const NAME_UNCHECKED = 'ระบบเทียบชื่อในเอกสารกับชื่อบัญชีไม่ได้ เพราะเขียนคนละภาษา กรุณาตรวจชื่อเอง';

export type NameCheck = 'match' | 'mismatch' | 'unknown';
export interface LeaveStudent { studentId: string | null; fullName: string | null }

const key = (text: string) => plain(text.normalize('NFC').replace(/ํา/g, 'ำ')).toLowerCase().replace(/[^a-z0-9\u0E00-\u0E7F]/g, '');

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

const TITLE = '(?:นางสาว|นาย|นาง|น\\.\\s*ส\\.|mr\\.?|mrs\\.?|miss|ms\\.?)';
const NAME_WORDS = '([\\u0E01-\\u0E4E]{2,}[ \\t]+(?:ณ[ \\t]+)?[\\u0E01-\\u0E4E]{2,}|[A-Za-z]{2,}[ \\t]+[A-Za-z]{2,})';
const NAME_PATTERNS = [
  // ช่องชื่อผู้ป่วยหรือผู้ลามาก่อน เพราะใบรับรองแพทย์มีชื่อแพทย์อยู่ด้วย
  new RegExp(`(?:ชื่อ[ \\t]*[-–]?[ \\t]*(?:(?:นาม)?สกุล)?[ \\t]*(?:ผู้ป่วย|คนไข้|ผู้ลา|นักศึกษา)|ผู้ป่วยชื่อ|patient(?:'s)?[ \\t]*name)[ \\t]*[:：]?[ \\t]*(?:${TITLE}[ \\t]*)?${NAME_WORDS}`, 'i'),
  new RegExp(`(?:^|[\\s:：])(?:นางสาว|นาย(?!แพทย์|สัตวแพทย์|ทะเบียน)|นาง|น\\.\\s*ส\\.|(?:mr|mrs|miss|ms)\\b\\.?)[ \\t]*${NAME_WORDS}`, 'i'),
  new RegExp(`(?:ชื่อ[ \\t]*[-–]?[ \\t]*(?:นาม)?สกุล|(?:^|\\n)[ \\t]*ชื่อ(?!สถาน|โรง|แพทย์)|(?:^|\\n)[ \\t]*name)[ \\t]*[:：]?[ \\t]*${NAME_WORDS}`, 'i'),
  // จดหมายและใบลาราชการไม่มีคำนำหน้า เช่น "ข้าพเจ้า สมมติ ตัวอย่าง"
  new RegExp(`(?:ข้าพเจ้า|ตรวจ(?:ร่างกาย)?|รหัส(?:นักศึกษา)?[ \\t]*[:：]?[ \\t]*\\d{6,})[ \\t]+(?!นาย|แพทย์|ได้|ขอ|พบ|มี|เป็น|แล้ว)${NAME_WORDS}`),
];

// ชื่อที่อ่านได้จากเอกสาร ใช้บอกผู้ส่งเท่านั้น ไม่ใช้ตัดสิน เพราะแต่ละฟอร์มวางชื่อไม่เหมือนกัน
export function readDocumentName(text: string): string | null {
  const tidy = tidyLeaveText(text).replace(/[*|#]/g, ' ');
  for (const pattern of NAME_PATTERNS) {
    const name = pattern.exec(tidy)?.[1];
    if (name) return name.replace(/\s+/g, ' ').slice(0, 100);
  }
  return null;
}

// unknown คือไม่มีข้อความให้เทียบ หรือเอกสารกับบัญชีเขียนคนละภาษา
export function checkLeaveName(text: string, student: LeaveStudent): NameCheck {
  const body = key(tidyLeaveText(text));
  if (student.studentId && body.includes(student.studentId)) return 'match';
  const words = (student.fullName ?? '').trim().replace(/^(?:นาย|นางสาว|นาง|น\.ส\.|mr\.?|mrs\.?|miss|ms\.?)\s*/i, '').split(/\s+/).map(key).filter(Boolean);
  // เอกสารมักไม่เขียนชื่อกลาง ใช้แค่ชื่อกับคำสุดท้ายของนามสกุล
  const names = words.length > 2 ? [words[0], words[words.length - 1]] : words;
  if (!names.length || !body) return 'unknown';
  if (names.every((name) => contains(body, name))) return 'match';
  const thaiLetters = (body.match(/[\u0E00-\u0E7F]/g) ?? []).length;
  const sameScript = /[\u0E00-\u0E7F]/.test(names.join(''))
    ? thaiLetters >= body.length / 5
    : /[a-z]{20}/.test(body.replace(/[^a-z]/g, '')) && thaiLetters < body.length / 2;
  return sameScript ? 'mismatch' : 'unknown';
}

export function nameMismatchMessage(text: string, student: LeaveStudent): string {
  const found = readDocumentName(text);
  return found
    ? `ชื่อในเอกสารคือ “${found}” ไม่ตรงกับชื่อบัญชี “${student.fullName}” จึงส่งใบลานี้ไม่ได้ กรุณาแนบใบของตัวเอง ถ้าเป็นใบของคุณแต่ระบบอ่านผิด ให้ถ่ายใหม่ให้ชัด`
    : `ไม่พบชื่อ “${student.fullName}” ในเอกสาร จึงส่งใบลานี้ไม่ได้ กรุณาแนบใบของตัวเอง หรือถ่ายใหม่ให้เห็นชื่อชัด`;
}

// ชนิดเอกสารเตือนอย่างเดียว เพราะหลักฐานลากิจมีหลายแบบ ส่วนชื่อไม่ตรงถูกกันตั้งแต่ตอนส่ง
export function checkLeaveDocument(text: string, student: LeaveStudent): string[] {
  const tidy = tidyLeaveText(text);
  if (!tidy.trim()) return [];
  const lines = plain(tidy).split('\n').map((line) => line.replace(/^[\s#*|:.\-–]+/, '').trim()).filter(Boolean);
  const warnings: string[] = [];
  // ใบเสร็จมีรายการ "ใบรับรองแพทย์ 100 บาท" ไม่ใช่ชื่อเอกสาร จึงดูว่าชื่อเอกสารแบบไหนมาก่อน
  const title = lines.findIndex((line) => LEAVE_TITLE.test(line) && !/บาท|\d\.\d{2}$/.test(line));
  const other = lines.slice(0, 8).findIndex((line) => OTHER_TITLE.test(line));
  const isOther = other >= 0 && (title < 0 || other < title);
  const body = lines.join(' ');
  if (isOther || (title < 0 && !LEAVE_WORDS.test(body) && !STUDENT_REQUEST.test(body))) warnings.push(NOT_LEAVE);
  const name = checkLeaveName(text, student);
  if (name === 'mismatch') warnings.push(NAME_MISSING);
  if (name === 'unknown') warnings.push(NAME_UNCHECKED);
  return warnings;
}

const thaiDay = (date: string, year = true) => {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${shortMonths[m - 1]}${year ? ` ${y + 543}` : ''}`;
};
const thaiDays = (from: string, to: string) => from === to ? thaiDay(from)
  : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${thaiDay(to)}`
    : `${thaiDay(from, from.slice(0, 4) !== to.slice(0, 4))} – ${thaiDay(to)}`;

// ดูจากเอกสารก่อน เพราะวันที่ในฟอร์มนักศึกษาแก้เองได้ ไม่บอกวันสิ้นสุดนับเป็นลาวันเดียว ไม่บอกวันลาเลยเทียบไม่ได้
export function checkLeaveDates(text: string, details: DocumentDetails | undefined, onDate: string, sentAt: string): string | null {
  const read = extractLeaveDraft(text, new Date(sentAt)).documentDetails;
  const { leaveStartDate: from, leaveEndDate } = read.leaveStartDate ? read : { leaveStartDate: '', leaveEndDate: '', ...details };
  const to = leaveEndDate || from;
  if (!from || (onDate >= from && onDate <= to)) return null;
  return `วันลาในเอกสารคือ ${thaiDays(from, to)} ไม่ตรงกับวันของคาบนี้ กรุณาตรวจเอกสาร`;
}
