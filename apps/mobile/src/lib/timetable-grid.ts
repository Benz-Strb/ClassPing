export interface TimetableEntry {
  courseCode: string;
  courseName: string;
  section: string;
  roomName: string;
  teacherName: string;
  weekday: number | null;
  startTime: string;
  endTime: string;
}

const DAY_ORDER = [0, 1, 2, 3, 4, 5, 6];
const DAY_NAMES = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const PALETTE = ['#D5E6F7', '#CFEFE3', '#FBF0C9', '#FADDD6', '#DEDDF7', '#D3EDF5', '#F4E4C8'];
const HOUR_WIDTH = 180;
const LABEL_WIDTH = 100;
const escapeXml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);

export function timeMinutes(value: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

const placeable = (row: TimetableEntry) => {
  const start = timeMinutes(row.startTime);
  const end = timeMinutes(row.endTime);
  return row.weekday !== null && DAY_ORDER.includes(row.weekday) && start !== null && end !== null && start < end;
};

// ทั้ง 7 วันเริ่มวันอาทิตย์ วันที่ไม่มีเรียนก็อยู่ด้วย ส่วนที่วันหรือเวลาไม่ครบแยกไว้ใน unplaced
export function weekDays(rows: TimetableEntry[]) {
  return {
    days: DAY_ORDER.map(weekday => ({ weekday, rows: rows.filter(row => row.weekday === weekday && placeable(row)).sort((a, b) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime)) })),
    unplaced: rows.filter(row => !placeable(row)),
  };
}

// ชื่อห้องที่ไม่ใช่เลข เช่น ออนไลน์ ไม่ต้องมีคำว่าห้องนำหน้า
export const roomLabel = (room: string) => /^\d/.test(room) ? `ห้อง ${room}` : room;
// CE360 กลุ่ม 001
export const courseLabel = (code: string, section?: string | null) => [code, section && `กลุ่ม ${section}`].filter(Boolean).join(' ');

function wrap(value: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  let used = 0;
  const sizeOf = (text: string) => [...text].reduce((sum, char) => sum + (/\p{M}/u.test(char) ? 0 : /[A-Zก-ฮ]/.test(char) ? 11 : 9), 0);
  // ตัดบรรทัดตามคำ คำเดียวยาวเกินช่องหรือเครื่องแยกคำไม่ได้ค่อยตัดตามตัวอักษร
  const words = typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? [...new Intl.Segmenter('th', { granularity: 'word' }).segment(value)].flatMap(({ segment }) => sizeOf(segment) > width ? [...segment] : [segment])
    : [...value];
  for (const word of words) {
    const size = sizeOf(word);
    if (used + size > width && line.trim()) { lines.push(line.trim()); line = ''; used = 0; }
    line += word;
    used += size;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

export interface TimetableLook {
  // สีของแต่ละคาบตามลำดับ
  slotColors?: string[];
  hourWidth?: number;
  days?: number[];
  // ตารางของอาจารย์คนเดียว ไม่บอกชื่อผู้สอนซ้ำทุกคาบ และให้เวลากับห้องอยู่บรรทัดเดียวกันถ้าพอ
  compact?: boolean;
}

export function buildTimetableGrid(rows: TimetableEntry[], identity?: { fullName: string; studentId: string }, t: (text: string) => string = value => value, { slotColors, hourWidth = HOUR_WIDTH, days = DAY_ORDER, compact = false }: TimetableLook = {}) {
  const valid = rows.flatMap((row, index) => placeable(row)
    ? [{ row, index, start: timeMinutes(row.startTime)!, end: timeMinutes(row.endTime)! }] : []);
  const startHour = Math.min(8, ...valid.map(item => Math.floor(item.start / 60)));
  const endHour = Math.max(18, ...valid.map(item => Math.ceil(item.end / 60)));
  const width = LABEL_WIDTH + (endHour - startHour) * hourWidth;
  const text = (x: number, y: number, value: string, size = 18, fill = '#162A3E', extra = '') =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${escapeXml(value)}</text>`;
  const parts = [text(24, 38, t('ตารางเรียนรายสัปดาห์'), 30, '#162A3E', 'font-weight="600"')];
  const headerY = identity ? 96 : 56;
  if (identity) parts.push(text(24, 74, `${identity.fullName}, ${t(`เลขนักศึกษา ${identity.studentId}`)}`, 20, '#162A3E'));
  const courseColors = new Map<string, string>();
  for (const { row } of valid) {
    const key = `${row.courseCode}:${row.section}`;
    if (!courseColors.has(key)) courseColors.set(key, PALETTE[courseColors.size % PALETTE.length]);
  }
  for (let hour = startHour; hour < endHour; hour++) {
    const x = LABEL_WIDTH + (hour - startHour) * hourWidth;
    parts.push(`<rect x="${x}" y="${headerY}" width="${hourWidth}" height="48" fill="${hour % 2 ? '#E6F0FA' : '#C9DCF1'}"/>`);
    parts.push(text(x + hourWidth / 2, headerY + 30, `${String(hour).padStart(2, '0')}:00 – ${String(hour + 1).padStart(2, '0')}:00`, 16, '#162A3E', 'text-anchor="middle"'));
  }
  let y = headerY + 48;
  const placements: { index: number; weekday: number; lane: number; x: number; y: number; width: number }[] = [];
  for (const [dayIndex, weekday] of days.entries()) {
    const laneEnds: number[] = [];
    const entries = valid.filter(item => item.row.weekday === weekday).sort((a, b) => a.start - b.start || a.end - b.end);
    const cards = entries.map(item => {
      let lane = laneEnds.findIndex(end => end <= item.start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = item.end;
      const cardWidth = Math.max(1, (item.end - item.start) / 60 * hourWidth - 8);
      const row = item.row;
      const time = `${row.startTime} – ${row.endTime}`;
      const room = t(row.roomName ? roomLabel(row.roomName) : 'ห้อง —');
      const lines = [
        ...wrap(t(courseLabel(row.courseCode || 'ไม่ระบุรหัส', row.section || (compact ? null : '—'))), cardWidth - 20),
        ...wrap(row.courseName || t('ยังไม่ระบุชื่อวิชา'), cardWidth - 20),
        ...(compact && wrap(`${time} ${room}`, cardWidth - 20).length === 1 ? [`${time} ${room}`] : [time, ...wrap(room, cardWidth - 20)]),
        ...(compact ? [] : wrap(row.teacherName || t('ยังไม่ระบุผู้สอน'), cardWidth - 20)),
      ];
      return { ...item, lane, cardWidth, lines };
    });
    const laneHeights = Array.from({ length: Math.max(1, laneEnds.length) }, (_, lane) =>
      Math.max(!cards.length ? 80 : compact ? 116 : 180, ...cards.filter(card => card.lane === lane).map(card => card.lines.length * 28 + 32)));
    const dayHeight = laneHeights.reduce((sum, height) => sum + height, 0);
    parts.push(`<rect x="${LABEL_WIDTH}" y="${y}" width="${width - LABEL_WIDTH}" height="${dayHeight}" fill="${dayIndex % 2 ? '#F8FAFD' : '#FFFFFF'}"/>`);
    parts.push(`<rect x="0" y="${y}" width="${LABEL_WIDTH}" height="${dayHeight}" fill="${dayIndex % 2 ? '#DCE8F6' : '#C9DCF1'}"/>`);
    parts.push(text(LABEL_WIDTH / 2, y + dayHeight / 2 + 8, t(DAY_NAMES[weekday]), 20, '#162A3E', 'text-anchor="middle"'));
    for (let hour = startHour; hour <= endHour; hour++) {
      const x = LABEL_WIDTH + (hour - startHour) * hourWidth;
      parts.push(`<path d="M${x} ${y}v${dayHeight}" stroke="#DCE5F0"/>`);
    }
    for (const card of cards) {
      const x = LABEL_WIDTH + (card.start - startHour * 60) / 60 * hourWidth + 4;
      const cardY = y + laneHeights.slice(0, card.lane).reduce((sum, height) => sum + height, 0) + 4;
      const fill = slotColors?.length ? slotColors[placements.length % slotColors.length] : courseColors.get(`${card.row.courseCode}:${card.row.section}`);
      placements.push({ index: card.index, weekday, lane: card.lane, x, y: cardY, width: card.cardWidth });
      parts.push(`<rect x="${x}" y="${cardY}" width="${card.cardWidth}" height="${laneHeights[card.lane] - 8}" rx="10" fill="${fill}"/>`);
      const textTop = cardY + (laneHeights[card.lane] - 8 - card.lines.length * 28) / 2 + 20;
      card.lines.forEach((line, index) => parts.push(text(x + card.cardWidth / 2, textTop + index * 28, line, 18, '#162A3E', `text-anchor="middle"${index === 0 ? ' font-weight="600"' : ''}`)));
    }
    y += dayHeight;
    parts.push(`<path d="M0 ${y}h${width}" stroke="#FFFFFF" stroke-width="2"/>`);
  }
  const height = y + 24;
  return {
    width, height, placements, omitted: rows.length - valid.length,
    xml: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Kanit-Regular, sans-serif"><rect width="${width}" height="${height}" fill="#FFFFFF"/>${parts.join('')}</svg>`,
  };
}
