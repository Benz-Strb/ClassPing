import assert from 'node:assert/strict';
import { test } from 'vitest';
import { buildTimetableGrid, roomLabel, timeMinutes, weekDays } from './timetable-grid.ts';

const entry = {
  courseCode: 'CE360', courseName: 'เทคโนโลยีบล็อกเชน', section: '511',
  roomName: '51106', teacherName: 'ดร. สมชาย ใจดี', weekday: 1,
  startTime: '09:00', endTime: '10:30',
};

test('positions half-hour cards proportionally and orders weekdays Sunday first', () => {
  const grid = buildTimetableGrid([entry, { ...entry, weekday: 0, startTime: '13:30', endTime: '16:30' }]);
  const [sunday, monday] = grid.placements;
  assert.deepEqual([sunday.weekday, monday.weekday], [0, 1]);
  assert.equal(monday.x, 284);
  assert.equal(monday.width, 262);
  assert.equal(sunday.x, 1094);
  assert.ok(monday.y > sunday.y);
  assert.ok(grid.xml.indexOf('อาทิตย์') < grid.xml.indexOf('จันทร์'));
});

test('groups the week by day from Sunday, sorted by time, and keeps incomplete rows apart', () => {
  const late = { ...entry, startTime: '13:00', endTime: '16:00' };
  const sunday = { ...entry, weekday: 0 };
  const undated = { ...entry, weekday: null };
  const { days, unplaced } = weekDays([late, undated, entry, sunday]);
  assert.deepEqual(days.map(day => day.weekday), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(days[0].rows, [sunday]);
  assert.deepEqual(days[1].rows, [entry, late]);
  assert.deepEqual(days[2].rows, []);
  assert.deepEqual(unplaced, [undated]);
});

test('separates simultaneous courses and reuses lanes after a course ends', () => {
  const grid = buildTimetableGrid([
    entry, { ...entry, startTime: '09:30', endTime: '11:00' },
    { ...entry, startTime: '10:30', endTime: '12:00' },
  ]);
  assert.deepEqual(grid.placements.map(card => card.lane), [0, 1, 0]);
});

test('expands hours and excludes incomplete or invalid times without guessing', () => {
  const grid = buildTimetableGrid([
    { ...entry, startTime: '06:30', endTime: '22:00' },
    { ...entry, weekday: null }, { ...entry, startTime: '25:00' },
    { ...entry, startTime: '12:00', endTime: '09:00' },
  ]);
  assert.equal(grid.omitted, 3);
  assert.equal(grid.placements.length, 1);
  assert.equal(grid.width, 100 + 16 * 180);
  assert.equal(timeMinutes('09:60'), null);
});

test('escapes OCR text in exported SVG and retains all course details', () => {
  const grid = buildTimetableGrid([{ ...entry, courseName: '<script>& test' }]);
  assert.ok(!grid.xml.includes('<script>'));
  assert.ok(grid.xml.includes('&lt;script&gt;&amp;'));
  for (const value of ['CE360', '511', '51106', '09:00', '10:30', 'สมชาย']) assert.ok(grid.xml.includes(value));
});

test('adds the word room only to room numbers', () => {
  assert.equal(roomLabel('7-304'), 'ห้อง 7-304');
  assert.equal(roomLabel('ออนไลน์'), 'ออนไลน์');
  assert.ok(!buildTimetableGrid([{ ...entry, roomName: 'ออนไลน์' }]).xml.includes('ห้อง ออนไลน์'));
});

test('orders a day by start time first, then by end time', () => {
  const long = { ...entry, startTime: '09:00', endTime: '16:00' };
  const next = { ...entry, startTime: '10:00', endTime: '12:00' };
  assert.deepEqual(weekDays([next, long, entry]).days[1].rows, [entry, long, next]);
});

test('puts the student name on the picture only when given', () => {
  const named = buildTimetableGrid([entry], { fullName: 'สมหญิง ใจดี', studentId: '66000001' }).xml;
  assert.ok(named.includes('สมหญิง ใจดี · เลขนักศึกษา 66000001'));
  assert.ok(!buildTimetableGrid([entry]).xml.includes('เลขนักศึกษา'));
});

test('keeps every card inside its own day without covering the header or another card', () => {
  const { xml, height } = buildTimetableGrid([entry, { ...entry, startTime: '09:30', endTime: '11:00' }, { ...entry, weekday: 2 }]);
  const boxes = (pattern) => [...xml.matchAll(pattern)].map(([, y, tall]) => ({ top: Number(y), bottom: Number(y) + Number(tall) }));
  const [header] = boxes(/<rect x="100" y="([\d.]+)" width="180" height="(48)"/g);
  const days = boxes(/<rect x="0" y="([\d.]+)" width="100" height="([\d.]+)"/g);
  const [first, second, tuesday] = boxes(/<rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)" rx="10"/g);
  const names = [...xml.matchAll(/<text x="50" y="([\d.]+)"/g)].map(([, y]) => Number(y));
  assert.equal(days.length, 7);
  assert.equal(days[0].top, header.bottom);
  days.slice(1).forEach((day, index) => assert.equal(day.top, days[index].bottom));
  assert.ok(days[1].top < first.top && first.bottom < second.top && second.bottom < days[1].bottom);
  assert.ok(days[2].top < tuesday.top && tuesday.bottom < days[2].bottom && days[6].bottom < height);
  names.forEach((y, index) => assert.ok(Math.abs(y - (days[index].top + days[index].bottom) / 2) < 12));
});

// อ่านรูปที่วาดกลับมาเป็นกล่องกับตัวหนังสือ
function drawn(rows, identity, look) {
  const grid = buildTimetableGrid(rows, identity, undefined, look);
  const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, Number.isNaN(Number(value)) ? value : Number(value)]));
  const rects = [...grid.xml.matchAll(/<rect [^>]*>/g)].map(([tag]) => attrs(tag));
  const texts = [...grid.xml.matchAll(/<text ([^>]*)>([^<]*)</g)].map(([, tag, value]) => ({ ...attrs(tag), value }));
  const lines = [...grid.xml.matchAll(/<path d="M([\d.]+) ([\d.]+)([vh])([\d.]+)"/g)].map(([, x, y, way, size]) => ({ x: Number(x), y: Number(y), way, size: Number(size) }));
  return { ...grid, texts, lines, cards: rects.filter(rect => rect.rx === 10), days: rects.filter(rect => rect.x === 0 && rect.width === 100), stripes: rects.filter(rect => rect.x === 100 && rect.height !== 48), hours: rects.filter(rect => rect.height === 48) };
}
// กว้างประมาณเดียวกับที่ใช้ตัดบรรทัด สระกับวรรณยุกต์ไม่กินที่
const wide = value => [...value].reduce((sum, char) => sum + (/\p{M}/u.test(char) ? 0 : /[A-Zก-ฮ]/.test(char) ? 11 : 9), 0);
const inside = (card, texts) => texts.filter(({ x, y }) => x > card.x && x < card.x + card.width && y > card.y && y < card.y + card.height);

test('keeps every line of text inside its card, centred both ways', () => {
  const long = { ...entry, courseName: 'การออกแบบและพัฒนาระบบสารสนเทศเพื่อการจัดการองค์กรขนาดใหญ่', teacherName: 'ผู้ช่วยศาสตราจารย์ ดร. ตัวอย่าง นามสกุลยาวมาก' };
  const { cards, texts } = drawn([long, { ...entry, weekday: 2, endTime: '12:00' }]);
  for (const card of cards) {
    const lines = inside(card, texts);
    assert.ok(lines.length >= 4);
    for (const line of lines) {
      assert.ok(wide(line.value) <= card.width - 20, line.value);
      assert.equal(line.x, card.x + card.width / 2);
    }
    lines.slice(1).forEach((line, index) => assert.equal(line.y - lines[index].y, 28));
    const above = lines[0].y - 20 - card.y, below = card.y + card.height - (lines.at(-1).y + 8);
    assert.ok(above >= 0 && below >= 0 && Math.abs(above - below) <= 1, `${above} ${below}`);
    assert.deepEqual(lines.map(line => line['font-weight'] ?? 400), [600, ...lines.slice(1).map(() => 400)]);
  }
  // ชื่อยาวได้หลายบรรทัดและข้อความไม่หาย การ์ดสูงขึ้นตาม
  const tall = inside(cards[0], texts).map(line => line.value).join('').replaceAll(' ', '');
  assert.ok(tall.includes(long.courseName) && tall.includes(long.teacherName.replaceAll(' ', '')));
  assert.ok(cards[0].height > cards[1].height);
});

test('breaks a word longer than the card letter by letter', () => {
  const { cards, texts } = drawn([{ ...entry, courseName: 'A'.repeat(60) }]);
  const lines = inside(cards[0], texts).filter(line => /^A+$/.test(line.value));
  assert.equal(lines.map(line => line.value).join(''), 'A'.repeat(60));
  // เต็มบรรทัดก่อนค่อยขึ้นบรรทัดใหม่
  assert.deepEqual(lines.map(line => line.value.length), [22, 22, 16]);
});

test('lines up hour labels, columns and guide lines', () => {
  const { hours, texts, lines, days, stripes, width, height } = drawn([entry]);
  assert.equal(hours.length, 10);
  hours.forEach((hour, index) => {
    assert.equal(hour.x, 100 + index * 180);
    const label = texts.find(text => text.value === `${String(8 + index).padStart(2, '0')}:00 – ${String(9 + index).padStart(2, '0')}:00`);
    assert.equal(label.x, hour.x + 90);
    assert.ok(label.y > hour.y && label.y < hour.y + hour.height);
  });
  assert.notEqual(hours[0].fill, hours[1].fill);
  assert.equal(hours[0].fill, hours[2].fill);
  days.forEach((day, index) => {
    assert.deepEqual([stripes[index].y, stripes[index].height, stripes[index].width], [day.y, day.height, width - 100]);
    const down = lines.filter(line => line.way === 'v' && line.y === day.y);
    assert.deepEqual(down.map(line => line.x), Array.from({ length: 11 }, (_, hour) => 100 + hour * 180));
    assert.ok(down.every(line => line.size === day.height));
    assert.ok(lines.some(line => line.way === 'h' && line.y === day.y + day.height && line.size === width));
    assert.equal(day.fill === days[0].fill, index % 2 === 0);
  });
  // วันว่างเตี้ยกว่าวันที่มีเรียน และเว้นท้ายรูป
  assert.ok(days[0].height < days[1].height);
  assert.ok(height > days[6].y + days[6].height);
});

test('gives the same course one colour and different courses different colours', () => {
  const other = { ...entry, courseCode: 'CE401', weekday: 2 };
  const { cards } = drawn([entry, { ...entry, weekday: 3 }, other, { ...entry, section: '512', weekday: 4 }]);
  assert.equal(cards[0].fill, cards[2].fill);
  assert.equal(new Set(cards.map(card => card.fill)).size, 3);
  assert.deepEqual(drawn([entry, other, { ...entry, weekday: 3 }], undefined, { slotColors: ['#111111', '#222222'] }).cards.map(card => card.fill), ['#111111', '#222222', '#111111']);
});

test('makes room for the name above the hours', () => {
  const plain = drawn([entry]), named = drawn([entry], { fullName: 'สมหญิง ใจดี', studentId: '66000001' });
  const name = named.texts.find(text => text.value.startsWith('สมหญิง'));
  const title = named.texts[0];
  assert.ok(title.y < name.y && name.y < named.hours[0].y);
  assert.ok(plain.hours[0].y < named.hours[0].y && plain.texts[0].y < plain.hours[0].y);
});

test('teacher layout drops the teacher name and shares a line for time and room when it fits', () => {
  const look = { compact: true, hourWidth: 150, days: [1, 2] };
  const { cards, texts, days, width } = drawn([{ ...entry, section: '', endTime: '12:00' }, { ...entry, weekday: 2, endTime: '10:00' }], undefined, look);
  assert.deepEqual([days.length, width], [2, 100 + 10 * 150]);
  assert.deepEqual(inside(cards[0], texts).map(line => line.value), ['CE360', 'เทคโนโลยีบล็อกเชน', '09:00 – 12:00 ห้อง 51106']);
  const narrow = inside(cards[1], texts).map(line => line.value);
  assert.ok(narrow.includes('09:00 – 10:00') && narrow.includes('ห้อง 51106') && !narrow.join().includes('สมชาย'));
});

test('says what is missing instead of leaving the card blank', () => {
  const { cards, texts } = drawn([{ ...entry, courseCode: '', courseName: '', section: '', roomName: '', teacherName: '', endTime: '12:00' }]);
  assert.deepEqual(inside(cards[0], texts).map(line => line.value), ['ไม่ระบุรหัส · กลุ่ม —', 'ยังไม่ระบุชื่อวิชา', '09:00 – 12:00', 'ห้อง —', 'ยังไม่ระบุผู้สอน']);
});

test('orders cards that start together by when they end', () => {
  const { placements } = buildTimetableGrid([{ ...entry, endTime: '12:00' }, entry]);
  assert.deepEqual(placements.map(card => [card.index, card.lane]), [[1, 0], [0, 1]]);
  assert.ok(placements[1].y > placements[0].y);
});

test('wraps long codes and rooms too, and never lets the shared line spill over', () => {
  const long = { ...entry, courseCode: 'CE360-LAB-BLOCKCHAIN', section: 'ABCDEFGHIJ', roomName: 'อาคารปฏิบัติการคอมพิวเตอร์ชั้นสิบเอ็ด', endTime: '10:00' };
  for (const look of [undefined, { compact: true }, ...[190, 200, 210, 220, 230, 240, 250].map(hourWidth => ({ compact: true, hourWidth }))]) {
    const { cards, texts } = drawn([long, { ...entry, weekday: 3, endTime: '10:00' }], undefined, look);
    for (const card of cards) for (const line of inside(card, texts)) assert.ok(wide(line.value) <= card.width - 20, `${line.value} ${card.width}`);
  }
});
