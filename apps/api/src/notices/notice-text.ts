import { weekdayOf } from '../sessions/plan-day.js';
import type { ClassChange, ExamChange } from './changes.js';

export const LANGS = ['th', 'en', 'zh'] as const;
export type Lang = (typeof LANGS)[number];

export interface Slot {
  date: string;
  start: string;
  end: string;
  room: string;
}

export type NoticeData =
  | { kind: 'checkin'; code: string; exam: boolean; time: string; late: boolean }
  | { kind: 'leave'; codes: string[] }
  | { kind: 'class'; code: string; change: ClassChange; slot: Slot }
  | { kind: 'exam'; code: string; change: ExamChange; title: string; slot: Slot }
  | { kind: 'exam_tomorrow'; code: string; title: string; slot: Slot };

export type NoticeKind = NoticeData['kind'];

const TH_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const EN_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ZH_DAYS = ['日', '一', '二', '三', '四', '五', '六'];

const CLASS_TITLE: Record<ClassChange, Record<Lang, string>> = {
  cancelled: { th: 'งดเรียน', en: 'class cancelled', zh: '停课' },
  back: { th: 'เรียนตามเดิม', en: 'class back to normal', zh: '恢复正常上课' },
  time: { th: 'เปลี่ยนเวลาเรียน', en: 'class time changed', zh: '更改上课时间' },
  room: { th: 'ย้ายห้อง', en: 'room changed', zh: '更换教室' },
  both: { th: 'เปลี่ยนเวลาและห้อง', en: 'time and room changed', zh: '更改时间和教室' },
};

const EXAM_TITLE: Record<ExamChange, Record<Lang, string>> = {
  new: { th: 'มีสอบ', en: 'exam scheduled', zh: '有考试' },
  moved: { th: 'เปลี่ยนกำหนดสอบ', en: 'exam changed', zh: '考试安排有变' },
  cancelled: { th: 'ยกเลิกสอบ', en: 'exam cancelled', zh: '考试取消' },
};

function dayText(date: string, lang: Lang): string {
  const [, month, day] = date.split('-').map(Number);
  const weekday = weekdayOf(date);
  if (lang === 'zh') return `${month}月${day}日 周${ZH_DAYS[weekday]}`;
  return lang === 'en'
    ? `${EN_DAYS[weekday]} ${day} ${EN_MONTHS[month - 1]}`
    : `${TH_DAYS[weekday]} ${day} ${TH_MONTHS[month - 1]}`;
}

function roomText(room: string, lang: Lang): string {
  if (!/^\d/.test(room)) return room;
  return { th: `ห้อง ${room}`, en: `Room ${room}`, zh: `${room} 教室` }[lang];
}

const words = (...parts: string[]) => parts.filter(Boolean).join(' ');

const whenAndWhere = ({ date, start, end, room }: Slot, lang: Lang) =>
  words(dayText(date, lang), `${start}–${end}`, roomText(room, lang));

const whenOnly = ({ date, start }: Slot, lang: Lang) => words(dayText(date, lang), start);

function checkInText({ code, time, exam, late }: Extract<NoticeData, { kind: 'checkin' }>, lang: Lang) {
  if (lang === 'th') return words(code, exam ? 'เข้าสอบ' : 'เข้าเรียน', `${time} น.`, late ? 'สาย' : '');
  if (lang === 'en') return `${words(code, exam ? 'exam' : '', 'at', time)}${late ? ', late' : ''}`;
  return `${code} ${time} ${exam ? '到考' : '到课'}${late ? '，迟到' : ''}`;
}

// ขึ้นบนหน้าจอล็อก คนอื่นเห็นได้ จึงไม่มีชื่อคน ผลใบลา เหตุผล หรือหมายเหตุ
export function noticeText(data: NoticeData, lang: Lang): { title: string; body: string } {
  switch (data.kind) {
    case 'checkin':
      return {
        title: { th: 'เช็กชื่อแล้ว', en: 'Checked in', zh: '已签到' }[lang],
        body: checkInText(data, lang),
      };
    case 'leave':
      return {
        title: { th: 'ผลใบลาออกแล้ว', en: 'Leave request reviewed', zh: '请假已审核' }[lang],
        body: words(
          data.codes.join(', '),
          { th: 'แตะเพื่อดูผล', en: 'Tap to see the result', zh: '点击查看结果' }[lang],
        ),
      };
    case 'class':
      return {
        title: words(data.code, CLASS_TITLE[data.change][lang]),
        body: data.change === 'cancelled' ? whenOnly(data.slot, lang) : whenAndWhere(data.slot, lang),
      };
    case 'exam':
      return {
        title: words(data.code, EXAM_TITLE[data.change][lang]),
        body: words(data.title, data.change === 'cancelled' ? whenOnly(data.slot, lang) : whenAndWhere(data.slot, lang)),
      };
    case 'exam_tomorrow':
      return {
        title: { th: `พรุ่งนี้สอบ ${data.code}`, en: `${data.code} exam tomorrow`, zh: `明天考试 ${data.code}` }[lang],
        body: words(data.title, whenAndWhere(data.slot, lang)),
      };
  }
}
