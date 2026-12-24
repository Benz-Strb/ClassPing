// ข้อความไทยเป็นตัวตั้ง ใช้ร่วมกันทั้งเว็บและแอป แต่ละฝั่งส่งคำแปลของตัวเองเข้ามา
export type Messages = Record<string, [en: string, zh: string]>;

export const LANGUAGES = [
  { code: "th", name: "ไทย" },
  { code: "en", name: "English" },
  { code: "zh", name: "中文" },
] as const;
export type Lang = (typeof LANGUAGES)[number]["code"];
export const asLang = (value: string | null | undefined): Lang => (value === "en" || value === "zh" ? value : "th");

const SEPARATOR = / · |, |\n/;
const THAI = /[\u0e00-\u0e7f]/;
const WEEKDAYS = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
const WEEKDAYS_SHORT = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
// เบราว์เซอร์และมือถือบางรุ่นย่อพฤหัสบดีเป็นคำนี้
const THURSDAY = "พฤหัส";
const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const MONTHS_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const EN_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const EN_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ZH_DAYS = ["日", "一", "二", "三", "四", "五", "六"];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const either = (...lists: string[][]) => lists.flat().map(escape).join("|");
// วันที่ที่ระบบเขียนเอง เช่น "พฤหัสบดี 24 ธ.ค.", "21–27 ธ.ค.", "11 ธันวาคม 2569", "ธ.ค. 2569"
const DATE = new RegExp(
  `(?<![\\u0e00-\\u0e7f])(?:(?:วัน)?(${either(WEEKDAYS, WEEKDAYS_SHORT, [THURSDAY])})(?:ที่)? )?(?:(\\d{1,2})(?:(\\s?[–-]\\s?)(\\d{1,2}))? )?(${either(MONTHS, MONTHS_SHORT)})(?: (25\\d\\d))?(?![\\u0e00-\\u0e7f])`,
  "g",
);

// ชื่อวันที่ตามด้วยเวลาหรือเลขวัน เช่น "จันทร์ 09:00–12:00"
const WEEKDAY = new RegExp(`(?<![\\u0e00-\\u0e7f])(${either(WEEKDAYS)})(?= \\d(\\d?:|\\d)?)`, "g");

function translateDates(text: string, lang: Lang) {
  const dated = text.replace(DATE, (_all, weekday?: string, day?: string, dash?: string, until?: string, month?: string, year?: string) => {
    const long = MONTHS.includes(month!);
    const at = (long ? MONTHS : MONTHS_SHORT).indexOf(month!);
    const dayAt = weekday === THURSDAY ? 4 : weekday ? Math.max(WEEKDAYS.indexOf(weekday), WEEKDAYS_SHORT.indexOf(weekday)) : -1;
    const ad = year ? Number(year) - 543 : null;
    const days = day ? `${day}${until ? `${dash}${until}` : ""}` : "";
    if (lang === "zh") {
      const date = `${ad ? `${ad}年` : ""}${at + 1}月${days ? `${days}日` : ""}`;
      return dayAt < 0 ? date : `${date} 周${ZH_DAYS[dayAt]}`;
    }
    const name = long ? EN_MONTHS[at] : EN_MONTHS[at].slice(0, 3);
    const weekdayName = dayAt < 0 ? "" : long ? EN_DAYS[dayAt] : EN_DAYS[dayAt].slice(0, 3);
    return [weekdayName, days, name, ad].filter(Boolean).join(" ");
  });
  return dated.replace(WEEKDAY, (day, _name, after?: string) => {
    const at = WEEKDAYS.indexOf(day);
    // หน้าเลขวันใช้ชื่อย่อ
    return lang === "zh" ? `周${ZH_DAYS[at]}` : after?.endsWith(":") ? EN_DAYS[at] : EN_DAYS[at].slice(0, 3);
  });
}

// ข้อความที่มีช่องเติม เช่น "ขาด {0} คน" จับจากข้อความจริงแล้วเติมกลับในภาษาที่เลือก
const patternsOf = (messages: Messages) => Object.keys(messages)
  .filter((key) => key.includes("{0}"))
  .map((key) => {
    const order: number[] = [];
    const source = key.split(/\{(\d+)\}/).map((part, index) => {
      if (index % 2 === 0) return escape(part);
      order.push(Number(part));
      return "([\\s\\S]*?)";
    }).join("");
    // ช่องที่อยู่ริมข้อความอาจกินไปถึงท่อนถัดไป เช่น "ห้อง 593 · CS101"
    const open = !SEPARATOR.test(key) && /^\{\d+\}|\{\d+\}$/.test(key);
    return { key, order, open, size: key.replace(/\{\d+\}/g, "").length, test: new RegExp(`^${source}$`) };
  })
  // ข้อความที่ระบุชัดกว่าต้องได้ลองก่อน
  .sort((a, b) => b.size - a.size);

// {0} คือค่าที่เติม ส่วน {0:day|days} เลือกคำเอกพจน์หรือพหูพจน์ตามค่านั้น
const fill = (message: string, values: string[]) =>
  message.replace(/\{(\d+)(?::([^|}]*)\|([^}]*))?\}/g, (_all, index: string, one?: string, many?: string) => {
    const value = values[Number(index)] ?? "";
    return many === undefined ? value : value === "1" ? one! : many;
  });

const CACHE_MAX = 2000;

export function createTranslate(messages: Messages) {
  const patterns = patternsOf(messages);

  function translateCore(text: string, lang: "en" | "zh"): string {
    const at = lang === "en" ? 0 : 1;
    if (Object.prototype.hasOwnProperty.call(messages, text)) return messages[text][at];
    for (const { key, order, open, test } of patterns) {
      const found = test.exec(text);
      if (!found) continue;
      const edges = [key.startsWith("{") ? found[1] : "", key.endsWith("}") ? found[order.length] : ""];
      if (open && edges.some((edge) => SEPARATOR.test(edge))) continue;
      const values: string[] = [];
      order.forEach((slot, index) => {
        values[slot] = translate(found[index + 1], lang);
      });
      return fill(messages[key][at], values);
    }
    // ข้อความที่ต่อกันหลายท่อน แปลทีละท่อน
    const parts = text.split(/(\n| · |, )/);
    if (parts.length > 1) return parts.map((part, index) => (index % 2 || !THAI.test(part) ? part : translate(part, lang))).join("");
    return translateDates(text, lang);
  }

  const cache = new Map<string, string>();

  // ข้อความไทยเป็นตัวตั้ง ไม่มีคำแปลก็แสดงไทยตามเดิม
  function translate(text: string, lang: Lang): string {
    if (lang === "th" || !THAI.test(text)) return text;
    const id = lang + text;
    const saved = cache.get(id);
    if (saved !== undefined) return saved;
    const [, before, core, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
    const result = before + translateCore(core, lang) + after;
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(id, result);
    return result;
  }

  return translate;
}
