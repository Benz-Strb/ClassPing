import { z } from 'zod';

const date = z.string().refine(value => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number(value.slice(0, 4)) >= 1900 && Number(value.slice(0, 4)) <= 2200 &&
  Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
  new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value), 'วันที่ต้องเป็น YYYY-MM-DD และมีอยู่จริง');
export const documentDetailsSchema = z.object({
  facility: z.string().trim().max(200).default(''),
  documentDate: date.default(''),
  leaveStartDate: date.default(''),
  leaveEndDate: date.default(''),
}).strict().refine(value => !value.leaveEndDate || (value.leaveStartDate && value.leaveEndDate >= value.leaveStartDate),
  'วันสิ้นสุดต้องมีวันเริ่มต้นและไม่อยู่ก่อนวันเริ่มต้น');
export type DocumentDetails = z.infer<typeof documentDetailsSchema>;

const months = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const shortMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const englishMonths = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const digits = (text: string) => text.replace(/[๐-๙]/g, c => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(c)));
// OCR มักทำวรรณยุกต์หล่น เช่น ตั้งแต่ เป็น ตั้งแต จึงเทียบวันที่และป้ายแบบไม่มีวรรณยุกต์
export const plain = (text: string) => text.replace(/[\u0E48-\u0E4B]/g, '');
const clean = (text: string) => text.replace(/^[\s:#*|.\-–]+|[\s#*|.]+$/g, '').trim();

const toIso = (day: number, month: number, year: number) => {
  // ปีสองหลักในเอกสารไทยเป็น พ.ศ. เช่น 69 คือ 2569
  if (year < 100) year += 2500;
  if (year >= 2400) year -= 543;
  const result = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return date.safeParse(result).success ? result : '';
};
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

// วันอ้างอิงตอนเลือกเดือนที่กำกวม ตั้งใหม่ทุกครั้งที่เรียก extractLeaveDraft
let today = new Date();
const undotted = (text: string) => text.replace(/[.\s]/g, '');

// OCR มักอ่านชื่อเดือนตกหรือเพี้ยน 1-2 ตัว เช่น ตุลาคม เป็น ตุลาม หรือทำจุดของเดือนย่อหาย เช่น ต.ค
// ใช้เดือนที่ตรงที่สุด ผิดได้ไม่เกินหนึ่งในสามของชื่อ ถ้าตรงเท่ากันหลายเดือน ใช้เดือนที่ทำให้วันที่ใกล้วันนี้ที่สุด
function monthOf(name: string, day: number, year: number): number {
  if (/^[a-z.,]+$/i.test(name)) return englishMonths.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  const exact = months.indexOf(name) + 1 || shortMonths.map(undotted).indexOf(undotted(name)) + 1;
  if (exact) return exact;
  const candidates = months
    .map((month, index) => ({ month: index + 1, score: distance(plain(name), plain(month)), allowed: Math.floor(month.length / 3) }))
    .filter(({ month, score, allowed }) => score <= allowed && toIso(day, month, year));
  const best = Math.min(...candidates.map(({ score }) => score));
  const tied = candidates.filter(({ score }) => score === best);
  if (tied.length <= 1) return tied[0]?.month ?? 0;
  const gap = (month: number) => Math.abs(Date.parse(`${toIso(day, month, year)}T00:00:00Z`) - today.getTime());
  return tied.reduce((best, next) => (gap(next.month) < gap(best.month) ? next : best)).month;
}

// อ่านวันที่ที่ขึ้นต้นข้อความ คืนวันที่และข้อความที่เหลือหลังวันที่
function matchDate(text: string): { value: string; rest: string } {
  const value = plain(digits(text)).trim().replace(/^(?:วันที|วัน|พ\.ศ\.|ค\.ศ\.)\s*/, '').replace(/^(?:on\s+)?(?:the\s+)?(?:date\s*[:：]?\s*)?/i, '');
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(value);
  if (iso) return { value: date.safeParse(iso[0]).success ? iso[0] : '', rest: value.slice(iso[0].length) };
  const numeric = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})(?!\d)/.exec(value);
  if (numeric) return { value: toIso(Number(numeric[1]), Number(numeric[2]), Number(numeric[3])), rest: value.slice(numeric[0].length) };
  const american = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s+(\d{4})(?!\d)/i.exec(value);
  if (american) return { value: toIso(Number(american[2]), monthOf(american[1], 0, 0), Number(american[3])), rest: value.slice(american[0].length) };
  const thai = /^(\d{1,2})(?:st|nd|rd|th)?\s*[-/]?\s*([^\s\d/-]+)\s*[-/]?\s*(?:พ\.ศ\.\s*|ค\.ศ\.\s*)?(\d{4}|\d{2})(?!\d)/.exec(value);
  if (thai) return { value: toIso(Number(thai[1]), monthOf(thai[2], Number(thai[1]), Number(thai[3])), Number(thai[3])), rest: value.slice(thai[0].length) };
  return { value: '', rest: value };
}
const readDate = (text: string) => matchDate(text).value;

// ช่วงลา เช่น "29 ตุลาคม 2569 ถึง 30 ตุลาคม 2569" หรือ "29-30 ตุลาคม 2569"
function readPeriod(text: string): [string, string] {
  const value = plain(digits(text)).trim().replace(/^(?:วันที|วัน)\s*/, '');
  const days = /^(\d{1,2})\s*(?:[-–]|ถึง(?:\s*วันที)?|และ(?:\s*วันที)?)\s*(\d{1,2})\s+([^\s\d]+)\s*(?:พ\.ศ\.\s*|ค\.ศ\.\s*)?(\d{4}|\d{2})(?!\d)/.exec(value);
  if (days) {
    const year = Number(days[4]);
    const month = monthOf(days[3], Number(days[1]), year);
    return [toIso(Number(days[1]), month, year), toIso(Number(days[2]), month, year)];
  }
  const slashed = /^(\d{1,2})\s*(?:[-–]|ถึง|และ)\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})(?!\d)/.exec(value);
  if (slashed) {
    const [first, last, month, year] = slashed.slice(1).map(Number);
    return [toIso(first, month, year), toIso(last, month, year)];
  }
  // เขียนปีไว้ที่วันสุดท้ายที่เดียว เช่น "21 ธันวาคม ถึงวันที่ 22 ธันวาคม 2569"
  const yearless = /^(\d{1,2})\s+([^\s\d]+)\s*(?:[-–]|(?:จน)?ถึง(?:\s*วันที)?)\s*(\d{1,2}\s+[^\s\d]+\s*(?:พ\.ศ\.\s*|ค\.ศ\.\s*)?\d{4})(?!\d)/.exec(value);
  if (yearless) {
    const last = readDate(yearless[3]);
    const month = monthOf(yearless[2], Number(yearless[1]), Number(last.slice(0, 4)));
    const year = Number(last.slice(0, 4)) - (month > Number(last.slice(5, 7)) ? 1 : 0);
    if (last && month) return [toIso(Number(yearless[1]), month, year), last];
  }
  const start = matchDate(value);
  const joiner = /^\s*(?:(?:จน)?ถึง\s*(?:วันที)?|to|until|till|through|[-–])\s*[:：]?\s*/i.exec(start.rest);
  return [start.value, start.value && joiner ? readEnd(start.rest.slice(joiner[0].length), start.value) : ''];
}

// วันสิ้นสุดที่ OCR อ่านเดือนหรือปีเพี้ยน ใช้เดือนและปีของวันเริ่ม ถ้าไม่ก่อนวันเริ่ม
function readEnd(text: string, start: string): string {
  // ปีห่างจากวันเริ่มเกิน 1 ปี ถือว่าอ่านเพี้ยน เช่น 2569 เป็น 2669
  const exact = readDate(text);
  if (exact && Math.abs(Number(exact.slice(0, 4)) - Number(start.slice(0, 4))) <= 1) return exact;
  const day = /^(\d{1,2})(?!\d)/.exec(plain(digits(text)).trim().replace(/^(?:วันที|วัน)\s*/, ''));
  if (!day) return '';
  const guess = `${start.slice(0, 8)}${day[1].padStart(2, '0')}`;
  return date.safeParse(guess).success && guess >= start ? guess : '';
}

// ช่องเติมคำในฟอร์ม เช่น "วันที่....21....เดือน....ธันวาคม....พ.ศ. 2569" ให้เหลือ "วันที่ 21 ธันวาคม พ.ศ. 2569"
// ใบลายาวไม่กี่พันตัวอักษร ตัดส่วนเกินกันไฟล์ที่ยาวผิดปกติทำให้ระบบช้า
const MAX_TEXT = 15_000;

export function tidyLeaveText(text: string): string {
  return digits(text.slice(0, MAX_TEXT).normalize('NFC'))
    .replace(/ํา/g, 'ำ')
    .replace(/<\/(?:tr|p|div|h\d)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\.{3,}|…+|_{2,}|[☐☑☒✓✔□■]/g, ' ')
    // คำแปลในฟอร์มสองภาษา เช่น "ตั้งแต่วันที่ (From):"
    .replace(/\(\s*(?:from|to|date|until)\s*\)|\(\s*[A-Za-z][A-Za-z ./]*\)(?=\s*[:：])/gi, ' ')
    .replace(/วัน(?:จันทร์|อังคาร|พุธ|พฤหัสบดี|พฤหัสฯ?|ศุกร์|เสาร์|อาทิตย์)ที่\s*/g, 'วันที่ ')
    .replace(/(\d{1,2})\s*เดือน\s*/g, '$1 ')
    .replace(/(\d{1,2})\s*month\s+([a-z]+)\s*year\s*/gi, '$1 $2 ')
    .replace(/(พ|ค)\s*\.?\s*ศ\s*\.?\s*(?=\d)/g, '$1.ศ. ')
    .replace(/[^\S\n]+/g, ' ');
}

const PLACE = '(?:คณะแพทยศาสตร์|โรงพยาบาล|รพ\\.|คลินิก|ศูนย์การแพทย์|ศูนย์บริการสาธารณสุข|ศูนย์สุขภาพ|สถานีอนามัย|สถาบัน|ห้องพยาบาล)';
// ตัดที่อยู่และข้อความต่อท้ายชื่อสถานพยาบาล
const placeName = (text: string) => clean(clean(text)
  .replace(/\s*(?:ที่อยู่|เลขที่|หมู่|ถนน|(?<=\s)ถ\.|ตำบล|(?<=\s)ต\.|แขวง|โทร|หนังสือรับรอง|ใบอนุญาต|วันที่|ใบรับรองแพทย์|\d+\/\d+).*$/, '')
  .replace(/^(?:สถานพยาบาล(?:ชื่อ)?)\s*[:：]?\s*/, '')).slice(0, 200);

function readFacility(lines: string[]): string {
  const start = new RegExp(`^(?:ใบรับรองแพทย์\\s*)?(?:(?:ชื่อ)?สถานพยาบาล(?:ชื่อ)?\\s*[:：]?\\s*)?(${PLACE}.*)$`);
  for (const line of lines) {
    const match = start.exec(line);
    if (match && placeName(match[1])) return placeName(match[1]);
  }
  // ฟอร์มแพทยสภาพิมพ์ชื่อไว้กลางบรรทัด เช่น "สถานที่ปฏิบัติงานประจำ โรงพยาบาล..."
  const labelled = new RegExp(`(?:สถานที่|สถานพยาบาล|เขียนที่|ตรวจที่|รักษาที่|(?:^|\\s)ณ\\s).*?(${PLACE}.*)$`);
  for (const line of lines) {
    const match = labelled.exec(line);
    if (match && placeName(match[1])) return placeName(match[1]);
  }
  // ชื่อที่คำว่าคลินิกหรือ Hospital อยู่กลางหรือท้ายชื่อ อยู่หัวกระดาษเท่านั้น
  const header = lines.slice(0, 6).find((line) => line.length <= 80 &&
    /คลินิก|โพลีคลินิก|เวชกรรม|\b(?:hospital|clinic|medical cent(?:er|re))\b/i.test(line) &&
    !/ข้าพเจ้า|ใบอนุญาต|วิชาชีพ|ตรวจร่างกาย|certif/i.test(line));
  return header ? placeName(header.replace(/^(?:place of examination|hospital(?: name)?\s*(?=[:：])|clinic(?: name)?\s*(?=[:：]))\s*(?:\([^)]*\))?\s*[:：]?\s*/i, '')) : '';
}

// คำแนะนำในวงเล็บของฟอร์ม เช่น "วินิจฉัยโรค (ควรบอกชื่อโรค ...)" ไม่ใช่เหตุผล
const withoutHint = (text: string) => clean(text.replace(/^\s*\(\s*(?:ควร|ระบุ|โปรด|please|specify)[^)]*\)?/i, ''));
// ข้อความหลังชื่อโรคที่เป็นความเห็นหรือช่วงวันลา
const untilAdvice = (text: string) => clean(text.replace(
  /\s*(?:(?:และ|จึง)?\s*(?:มี)?ความเห็น|(?:จึง)?(?:เห็น)?(?:สม)?ควร(?:ให้)?(?:หยุด|พัก|ลา)|(?:แนะนำ)?ให้(?:หยุด|พัก|ลา)|ตั้งแต่วัน|ขอลาตั้งแต่|มีกำหนด|(?:and )?(?:should|needs? to|is advised to|must) rest).*$/i, '')
  // จดหมายลา "เนื่องด้วยข้าพเจ้า (ชื่อ) ต้อง..." เอาแค่เหตุผล
  .replace(/^(?:ข้าพเจ้า|ผม|กระผม|ดิฉัน|หนู).*?(?=ต้อง|มี(?:อาการ|ไข้|ธุระ|ความ|กิจ|นัด)|ป่วย|ไม่สบาย|เป็น|ติด|เดินทาง|ไป)/, ''));
const notReason = /^(?:ชื่อ|รหัส|วันที่|แพทย์|โรงพยาบาล|คลินิก|ลงชื่อ|สรุป|ความเห็น|ขอรับรอง|Date|Doctor|Hospital|Name|Physician)/i;

// หนังสือจากคณะหรือชมรมที่ขอตัวนักศึกษาไปกิจกรรม เช่น "เรื่อง ขอความอนุเคราะห์ให้นักศึกษาเข้าร่วมการแข่งขัน"
export const STUDENT_REQUEST = /ขอ(?:ความอนุเคราะห์?|อนุญาต)\s*(?:ให้?|นำ|พา|ส่?ง)?\s*(?:นักศึกษา|นิสิต)/;
const requestSubject = new RegExp(`^เรื่?อง\\s*[:：]?\\s*${STUDENT_REQUEST.source}\\s*(?!ลา)(.+)$`);

function readReason(lines: string[]): string {
  const label = /^(?:\d+[.)]\s*)?(?:เหตุผล(?:การลา|ในการลา)?|สาเหตุ(?:การลา)?|เนื่องจาก|เนื่องด้วย|ขอลาเนื่องจาก|(?:ผล)?การวินิจฉัย(?:โรค)?|วินิจฉัย(?:โรค)?(?:ว่า)?(?:ป่วย)?(?:เป็น(?=โรค))?|(?:ปรากฏ|ปรากฎ)ว่า(?:ป่วย)?(?:เป็น|ด้วย)?|อาการ(?:สำคัญ|ป่วย)?(?:ที่พบ)?|โรคที่(?:ตรวจ)?พบ|ผลการตรวจ(?:ร่างกาย)?|โรค(?=[\s:：])|ป่วยเป็น|ป่วยด้วย|มีความจำเป็นต้อง|ตรวจพบ(?:ว่า)?(?:เป็น)?|พบ(?:ว่า)?(?:เป็น)?|(?:Provisional |Final |Clinical )?Diagnosis|Impression|Dx|Symptoms?|Reason)\s*(?:\/\s*[A-Za-z ]+|\([A-Za-z ./]+\))?\s*[:：\-–—.]?\s*(.*)$/i;
  const inline = /(?:ป่วยเป็น|ป่วยด้วย|พบว่า(?:ป่วย)?(?:เป็น)?|วินิจฉัย(?:โรค)?ว่า(?:เป็น)?|ขอลา.*?เนื่องจาก|เนื่องจาก(?=ป่วย|มีไข้|เป็น|ต้อง|มีธุระ)|ขอลา[^ ]*\s*(?:เพราะ|เพื่อ)|diagnosed (?:with|as)|suffering from)\s*[:：]?\s*(.+)$/i;
  for (let i = 0; i < lines.length; i++) {
    const match = label.exec(lines[i]);
    if (!match) continue;
    const own = withoutHint(match[1]);
    // ฟอร์มที่เว้นช่องไว้บรรทัดถัดไป คำแนะนำในวงเล็บอาจกินหลายบรรทัด
    let next = own;
    for (let j = i + 1; !next && j <= i + 2 && j < lines.length; j++) {
      if (/^\(|^[^(]*\)$/.test(lines[j]) && !own) { next = withoutHint(lines[j].replace(/^[^(]*\)\s*/, '')); continue; }
      next = lines[j];
    }
    if (next && !notReason.test(next)) {
      const reason = untilAdvice(next).slice(0, 1000);
      if (reason) return reason;
    }
  }
  for (const line of lines) {
    const reason = untilAdvice(inline.exec(line)?.[1] ?? '').slice(0, 1000);
    if (reason) return reason;
  }
  // บางใบเขียนโรคไว้ในช่องความเห็นแพทย์
  for (const line of lines) {
    const opinion = /^(?:สรุป)?(?:ความเห็น|ความคิดเห็น)(?:ของ)?(?:แพทย์)?\s*[:：]?\s*(.+)$/.exec(line);
    const reason = opinion && !/^(?:และ|ของ)/.test(opinion[1]) ? untilAdvice(withoutHint(opinion[1])) : '';
    if (reason) return reason.slice(0, 1000);
  }
  for (const line of lines) {
    const subject = requestSubject.exec(line)?.[1];
    if (subject) return clean(subject).slice(0, 1000);
  }
  return lines.find(line => /(?:สมควรให้|เห็นควรให้|แนะนำให้|ให้)(?:หยุดพักรักษาตัว|พักรักษาตัว|หยุดเรียน|พักฟื้น|หยุดงาน)/.test(line))?.slice(0, 1000) ?? '';
}

// ใช้กับข้อความที่ตัดวรรณยุกต์แล้ว
const FORM_TITLE = /^(?:แบบ(?:ฟอร์?ม)?\s*)?ใบลา\D*?(?=\s*(?:วันที|ตังแต|ระหวาง|$))/;
const SUBJECT = /^เรือง\D*$/;

export function extractLeaveDraft(text: string, now = new Date()) {
  today = now;
  const lines = tidyLeaveText(text).split('\n').map(clean).filter(Boolean);
  const reason = readReason(lines);
  const facility = readFacility(lines);
  const dateLabel = /^(?:วัน\s*\/?\s*เดือน\s*\/?\s*ปี(?!\s*เกิด)|วันที(?:ออกเอกสาร|ออกใบรับรอง|ตรวจ)?|Date(?: of (?:issue|examination))?|Issued? (?:date|on))\s*(?:\/\s*Date|\(Date\))?\s*[:：]?\s*/i;
  const plainLines = lines.map(plain);
  const readable = (value: string) => readDate(value.replace(/^\s*[:：]\s*/, ''));
  let documentDate = '';
  // วันที่ออกใบที่เขียนชัดเจนมาก่อน แล้วจึงบรรทัดที่ขึ้นต้นว่าวันที่ (ค่าอาจอยู่บรรทัดถัดไป)
  for (const line of plainLines) {
    documentDate ||= readable(/(?:ออกให|ออกเอกสาร|ออกใบรับรอง)(?:ไว)?\s*(?:เมือ|ณ)?\s*(?:วันที)?\s*(.*)$/.exec(line)?.[1] ?? '');
  }
  for (const [i, line] of plainLines.entries()) {
    if (dateLabel.test(line)) documentDate ||= readable(line.replace(dateLabel, '') || plainLines[i + 1] || '');
  }
  // หัวจดหมายที่เขียนที่กับวันที่อยู่บรรทัดเดียวกัน
  for (const line of plainLines.slice(0, 8)) {
    documentDate ||= readable(/(?<!ตังแต|ถึง|เมือ|นัด)\s(?:วันที|date\s*:)\s*(\d.*)$/i.exec(line)?.[1] ?? '');
    // จดหมายที่เขียนวันที่ลอย ๆ ไว้มุมบน
    const alone = matchDate(line);
    if (!alone.rest.trim()) documentDate ||= alone.value;
  }
  const joined = plainLines.join(' ');
  // หัวกระดาษกับบรรทัดเรื่องมีคำว่าลา ถ้าต่อกับบรรทัด "วันที่" จะกลายเป็นวันลา ทั้งที่เป็นวันที่เขียนใบ
  const body = plainLines.map((line, i) => SUBJECT.test(line) && !/^(?:ใน|ตังแต|ระหวาง)/.test(plainLines[i + 1] ?? '')
    ? '' : line.replace(FORM_TITLE, '')).join(' ');
  let period: [string, string] = ['', ''];
  const starts = /(?:ตังแต\s*วันที|ตังแต|วันทีลา|วันเริม(?:ตน)?(?:ลา)?|เริม(?:ตน)?(?:ลา)?วันที|ระหวาง(?:วันที)?|(?:ลา|พัก|หยุด)[^\d]{0,25}(?:\d{1,2}\s*วัน\s*)?(?:ใน)?วันที(?:ลา)?|\bfrom(?: date)?\b|\bstart(?:ing)? date\b)\s*[:：]?\s*/gi;
  for (const match of body.matchAll(starts)) {
    const found = readPeriod(body.slice(match.index + match[0].length, match.index + match[0].length + 200));
    if (!period[0]) period = found;
    // นอนโรงพยาบาลแล้วให้พักต่อ เป็นสองช่วงติดกัน นับรวมเป็นช่วงเดียว
    else if (period[1] && found[1] > period[1] && Date.parse(found[0]) - Date.parse(period[1]) <= 86_400_000 && found[0] >= period[0]) period = [period[0], found[1]];
  }
  // OCR อ่านคำนำหน้าผิด เช่น "สั่งแต่วันที่" ให้หาวันที่สองวันที่เชื่อมด้วยคำว่าถึง
  if (!period[0]) {
    let tries = 0;
    for (const match of joined.matchAll(/(?<!\d)\d{1,2}(?=[\s/.-])/g)) {
      if (++tries > 100) break;
      // ช่วงวันที่ยาวไม่เกินนี้
      const found = readPeriod(joined.slice(match.index, match.index + 200));
      if (found[0] && found[1]) { period = found; break; }
    }
  }
  // หนังสือขอตัวไม่ได้เขียนว่าลา ใช้วันที่จัดกิจกรรมแทน
  const event = !period[0] && STUDENT_REQUEST.test(joined) && /(?:แขงขัน|กิจกรรม|ประกวด|อบรม|สัมมนา|ดูงาน|แสดง|จัด)[^\d]{0,60}วันที\s*/.exec(joined);
  if (event) period = readPeriod(joined.slice(event.index + event[0].length, event.index + event[0].length + 200));
  const [leaveStartDate, periodEnd] = period;
  // ถ้าไม่ได้เขียนต่อจากวันเริ่ม ให้หาป้ายวันสิ้นสุดแยก
  const end = joined.match(/(?:(?:จน)?ถึง\s*วันที|วันสินสุด(?:ลา)?|สินสุดวันที|\bend date\b)\s*[:：]?\s*(.+)/i);
  const parsedEnd = periodEnd || (end ? readDate(end[1]) : '');
  // บอกวันเริ่มกับจำนวนวัน แต่ไม่ได้เขียนวันสิ้นสุด
  const count = end || periodEnd ? null : /(?:หยุด|พัก|ลา|กำหนด|จำนวน|รวม|rest)[^\d]{0,25}(\d{1,2})\s*(?:วัน(?!ที)|days?)/i.exec(joined);
  const counted = leaveStartDate && count && Number(count[1]) >= 1
    ? new Date(Date.parse(`${leaveStartDate}T00:00:00Z`) + (Number(count[1]) - 1) * 86_400_000).toISOString().slice(0, 10) : '';
  const lastDay = parsedEnd || counted;
  const leaveEndDate = leaveStartDate && lastDay >= leaveStartDate ? lastDay : '';
  const documentDetails = { facility, documentDate, leaveStartDate, leaveEndDate };
  const missingFields = [!reason && 'reason', ...Object.entries(documentDetails).filter(([, value]) => !value).map(([key]) => key)].filter(Boolean);
  return { reason, documentDetails, missingFields };
}
