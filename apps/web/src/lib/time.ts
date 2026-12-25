const OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const TZ = "Asia/Bangkok";

export const WEEKDAYS = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];

export function bangkokDate(now: Date): string {
  return new Date(now.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

export function formatDate(date: string): string {
  return new Date(`${date}T12:00:00+07:00`).toLocaleDateString("th-TH", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: TZ,
  });
}

// เช่น อังคาร 22 ธ.ค.
export function formatDay(date: string): string {
  const [, month, day] = date.split("-").map(Number);
  return `${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${day} ${MONTHS[month - 1]}`;
}

// เช่น อังคารที่ 22 ธันวาคม
export function formatLongDay(date: string): string {
  const at = new Date(`${date}T00:00:00Z`);
  return `${WEEKDAYS[at.getUTCDay()]}ที่ ${at.getUTCDate()} ${at.toLocaleDateString("th-TH", { month: "long", timeZone: "UTC" })}`;
}

const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

// YYYY-MM-DD (ค.ศ. จาก API) แสดงเป็น พ.ศ. เช่น 7 พ.ย. 2569
export function formatBuddhistDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1] ?? match[2]} ${Number(match[1]) + 543}`;
}

// เช่น 7–12 พ.ย. 2569 หรือ 28 พ.ย. – 3 ธ.ค. 2569
export function formatDateRange(from: string, to: string): string {
  if (from === to) return formatBuddhistDate(to);
  const day = Number(from.slice(8));
  if (from.slice(0, 7) === to.slice(0, 7)) return `${day}–${formatBuddhistDate(to)}`;
  const start = from.slice(0, 4) === to.slice(0, 4) ? `${day} ${MONTHS[Number(from.slice(5, 7)) - 1]}` : formatBuddhistDate(from);
  return `${start} – ${formatBuddhistDate(to)}`;
}

export function formatTime(iso: string): string {
  return new Date(new Date(iso).getTime() + OFFSET_MS).toISOString().slice(11, 16);
}

// เวลา HH:mm (เวลาไทย) ของคาบ -> ISO มี offset คาบที่ข้ามเที่ยงคืนและเวลาน้อยกว่าเวลาเริ่ม = วันถัดไป
export function bangkokTimeToIso(
  onDate: string,
  hhmm: string,
  startsAt: string,
  endsAt: string,
): string {
  let ms = Date.parse(`${onDate}T${hhmm}:00+07:00`);
  if (bangkokDate(new Date(endsAt)) > onDate && ms < Date.parse(startsAt)) ms += DAY_MS;
  return new Date(ms).toISOString();
}

// เวลากลับที่จะส่ง: ไม่ได้แก้เวลา (HH:mm ตรงกับค่าเดิม) ใช้ค่าเดิมทั้งวินาที แก้แล้วค่อยแปลงจาก HH:mm
export function chooseBackAt(
  original: string | null,
  hhmm: string,
  session: { onDate: string; startsAt: string; endsAt: string },
): string {
  if (original && formatTime(original) === hhmm) return original;
  return bangkokTimeToIso(session.onDate, hhmm, session.startsAt, session.endsAt);
}
