import { expect, it } from 'vitest';
import { beam, classroomLayout, drawClassroom, studentArm, type Item, type Shape } from './classroom';

const SIZES = [[320, 568], [360, 640], [393, 852], [430, 932], [820, 1180], [1024, 768], [1366, 650], [1440, 900], [1920, 1080], [844, 390]] as const;
const shapes = (items: Item[]): Shape[] => items.flatMap(item => 'items' in item ? [...(item.clip ? [{ d: item.clip }] : []), ...shapes(item.items)] : [item]);
const roomOf = (width: number, height: number) => { const { board, logo } = classroomLayout(width, height); return { board, logo, room: drawClassroom(width, height, board, logo) }; };

it.each(SIZES)('วาดห้องครบทุกขนาดจอ %ix%i', (width, height) => {
  const { board, logo, room } = roomOf(width, height);
  const all = shapes([...room.room, ...room.cells, room.camera, room.plant, room.teacher, ...room.students]);
  expect(all.filter(({ d }) => !d.startsWith('M') || /NaN|Infinity|undefined/.test(d))).toEqual([]);
  // โลโก้ กระดาน และแถวหน้าสุดเรียงลงมาไม่ทับกัน
  expect(logo.y).toBeGreaterThan(0);
  expect(board.y).toBeGreaterThan(logo.y + logo.size);
  const first = room.seats.filter(({ row }) => row === 0);
  expect(Math.min(...first.map(({ y, scale }) => y - 42 * scale))).toBeGreaterThan(board.y + board.height);
  expect([board.x >= 0, board.x + board.width <= width]).toEqual([true, true]);
  // มีทั้งคนมาและที่ว่าง และทุกที่นั่งมีช่องเช็กชื่อของตัวเอง
  expect(new Set(room.seats.map(({ person }) => !!person))).toEqual(new Set([true, false]));
  expect(room.cells.map(({ key }) => key)).toEqual(room.seats.map(({ key }) => key));
});

it('กระดานสูงขึ้นเพราะข้อความเตือน พื้นห้องกับที่นั่งเลื่อนลงตาม', () => {
  const { board, logo, room } = roomOf(360, 640), tall = drawClassroom(360, 640, { ...board, height: board.height + 90 }, logo);
  expect(tall.seats[0].y).toBeGreaterThan(room.seats[0].y);
  expect(tall.seats[0].y - 42 * tall.seats[0].scale).toBeGreaterThan(board.y + board.height + 90);
});

it.each([[320, 568], [360, 640], [393, 852], [820, 1180]] as const)('จอตั้ง %ix%i หัวอาจารย์ไม่ขึ้นไปถึงปุ่ม แม้กระดานจะสูงขึ้น', (width, height) => {
  const { board, logo } = roomOf(width, height);
  for (const more of [0, 60, 120, 200]) {
    const bottom = board.y + board.height + more, [, y, scale] = drawClassroom(width, height, { ...board, height: board.height + more }, logo).teacher.at!;
    expect(y - 44 * scale).toBeGreaterThanOrEqual(bottom - 62);
  }
});

it('จอมีรอยบาก โลโก้ไม่อยู่ใต้แถบเวลา', () => {
  expect(classroomLayout(393, 852, 59).logo.y).toBeGreaterThanOrEqual(59);
});

it('กล้องหันไปทางคนที่ถูกเรียก ลำแสงออกจากเลนส์ไปถึงคนนั้น', () => {
  const { room } = roomOf(1440, 900), [x, y] = room.camera.at!;
  const left = room.aim([x - 500, y + 400]), right = room.aim([x + 500, y + 400]);
  expect(left.turn[0]).toBeLessThan(0);
  expect(right.turn[0]).toBeGreaterThan(0);
  expect(Math.hypot(...room.aim([x + 9000, y]).turn)).toBeCloseTo(1);
  expect(beam([10, 10], [100, 10], 20).startsWith('M10 10')).toBe(true);
});

it('ยกมือแล้วมืออยู่เหนือหัว วางมือแล้วอยู่ที่โต๊ะ', () => {
  const hand = (t: number) => Number(studentArm(t).palm.split(' ')[1].split('a')[0]);
  expect(hand(1)).toBeLessThan(-42);
  expect(hand(0)).toBeGreaterThan(42);
});
