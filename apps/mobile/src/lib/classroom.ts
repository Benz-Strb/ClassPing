// ห้องเรียนในหน้าเข้าสู่ระบบ มองจากหลังห้องไปที่กระดาน เว็บกับแอปวาดจากไฟล์นี้ไฟล์เดียว
export type Point = readonly [number, number];
export interface Shape { d: string; fill?: string; stroke?: string; width?: number; opacity?: number }
export interface Group {
  // zone คือชิ้นที่ชี้หรือแตะได้ part คือชิ้นข้างในที่ขยับได้
  zone?: string;
  part?: string;
  key?: string;
  at?: readonly [x: number, y: number, scale: number];
  clip?: string;
  items: Item[];
}
export type Item = Shape | Group;
export interface Box { x: number; y: number; width: number; height: number }
export interface Seat { key: string; row: number; x: number; y: number; scale: number; person: Person | null; bag: string | null; desk: 'laptop' | 'book' | null }
interface Person { hair: 'short' | 'tail' | 'long' | 'bun'; skin: number; tone: number }

const SKIN = [['#F3CBA5', '#DFAE84'], ['#E5B287', '#CC9468'], ['#C98F65', '#AE744C']];
const HAIR = [['#2A2F3A', '#4A5364'], ['#4B3428', '#6E5040'], ['#1E2733', '#3E4C5E']];
const NAVY = '#1D3650', INK = '#17324D', WHITE = '#FFFFFF', SKY = '#9FD0F5', GOLD = '#E3A94B', CORAL = '#E07A66', PALE = '#A9CCEB', TILE = '#D3E1EE', BLUE = '#5B95CC', METAL = '#9FB2C5';
export const ROOM = { wall: '#E4EFF8', floor: '#E9F1F8', board: '#23476B', ray: '#8CC4F2', ring: '#5B95CC', mark: '#3F7FC1', none: GOLD, page: WHITE };
const BAGS: Record<string, readonly [light: string, base: string, dark: string]> = { coral: ['#EE9A88', CORAL, '#C25F4D'], teal: ['#6DBBAD', '#4FA394', '#3B8477'], gold: ['#F0C377', GOLD, '#C68D35'] };
// ไล่เฉดซ้ายไปขวา แสงมาจากหน้าต่างฝั่งซ้าย
export const GRADIENTS = {
  shirt: { from: 0.26, to: 0.98, colors: [WHITE, '#CFDFEE'] },
  coat: { from: 0.42, to: 0.82, colors: ['#3F78AF', '#2F5E8D'] },
  coral: { from: 0.5, to: 0.9, colors: [CORAL, '#C25F4D'] },
  teal: { from: 0.5, to: 0.9, colors: ['#4FA394', '#3B8477'] },
  gold: { from: 0.5, to: 0.9, colors: [GOLD, '#C68D35'] },
} as const;

const near = (value: number) => Math.round(value * 100) / 100;
export const mix = (from: number, to: number, t: number) => from + (to - from) * t;
const between = (from: Point, to: Point, t: number): Point => [mix(from[0], to[0], t), mix(from[1], to[1], t)];
export const path = (points: readonly Point[]) => `M${points.map(([x, y]) => `${near(x)} ${near(y)}`).join('L')}`;
const area = (points: readonly Point[]) => `${path(points)}Z`;
export const disc = ([x, y]: Point, rx: number, ry = rx) => `M${near(x - rx)} ${near(y)}a${near(rx)} ${near(ry)} 0 1 0 ${near(rx * 2)} 0a${near(rx)} ${near(ry)} 0 1 0 ${near(-rx * 2)} 0Z`;
export const rect = (x: number, y: number, width: number, height: number, radius: number) => {
  const r = near(Math.min(radius, width / 2, height / 2)), w = near(width - r * 2), h = near(height - r * 2);
  return `M${near(x + r)} ${near(y)}h${w}a${r} ${r} 0 0 1 ${r} ${r}v${h}a${r} ${r} 0 0 1 ${-r} ${r}h${-w}a${r} ${r} 0 0 1 ${-r} ${-r}v${-h}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
};
const fill = (d: string, color: string, opacity?: number): Shape => ({ d, fill: color, opacity });
const line = (d: string, color: string, width: number, opacity?: number): Shape => ({ d, stroke: color, width, opacity });
const shadow = (at: Point, rx: number, ry: number) => fill(disc(at, rx, ry), NAVY, 0.11);

// แขนที่ยกตาม t จาก 0 คือวางบนโต๊ะ ถึง 1 คือยกสุด
export function studentArm(t: number) {
  const shoulder: Point = [42, 60], elbow = between([62, 96], [72, 14], t), hand = between([57, 76], [64, -62], t);
  return { sleeve: path([shoulder, between(shoulder, elbow, 0.94)]), fore: path([elbow, hand]), palm: disc(hand, mix(8.4, 12, t)) };
}
export function teacherArm(t: number, sway = 0) {
  const elbow = between([-62, 132], [-86, 70], t), hand = between([-34, 170], [-90 + sway, -8], t);
  return { sleeve: path([[-44, 76], elbow]), fore: path([elbow, hand]), palm: disc(hand, mix(9, 12.5, t)), smile: `M-9 ${near(22 - t)}Q0 ${near(28 + t * 5)} 9 ${near(22 - t)}` };
}
// ลำแสงจากกล้องไปถึงคนที่ถูกเช็ก
export function beam(from: Point, to: Point, radius: number) {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]) + Math.PI / 2;
  return area([from, ...Array.from({ length: 11 }, (_, i): Point => { const t = angle - i / 10 * Math.PI; return [to[0] + Math.cos(t) * radius, to[1] + Math.sin(t) * radius]; })]);
}

function student({ row, person, bag, desk }: Seat): Item[] {
  const cup = row === 0 ? BAGS.teal : BAGS.coral, cover = [BAGS.teal, BAGS.coral, BAGS.gold][row % 3][1];
  const behind: Item[] = [
    shadow([0, 232], 108, 17),
    line('M-98 98V216M98 98V216', METAL, 8), fill('M-98 64H98L112 88H-112Z', '#F2D5A6'), fill(rect(-112, 87, 224, 12, 4), '#DDB67E'),
    ...(desk === 'laptop' ? [
      fill('M-100 78H-46L-44 85H-104Z', '#C9D6E2'), fill(rect(-101, 34, 56, 45, 5), METAL), fill(rect(-97, 38, 48, 37, 2.5), '#CDE6FB'), line('M-89 50h28M-89 59h18', BLUE, 4),
    ] : desk === 'book' ? [
      fill('M-96 67H-48L-46 86H-104Z', cover), fill('M-92 65H-75L-76 83H-98ZM-72 65H-52L-50 83H-73Z', WHITE),
    ] : []),
    ...(row === 1 ? [] : [fill(rect(72, 50, 17, 28, 5), cup[1]), fill(disc([80.5, 53], 8.5, 3), cup[0])]),
    ...(bag ? [{ zone: 'bag', items: [
      line('M92 158Q92 136 104 136Q116 136 116 158', BAGS[bag][2], 6), fill('M74 226V174Q74 150 104 150Q134 150 134 174V226Q134 234 126 234H82Q74 234 74 226Z', `url(#${bag})`), fill(rect(83, 190, 42, 36, 9), BAGS[bag][0]), line('M92 202h24', BAGS[bag][2], 4),
    ] }] : []),
    line('M-40 170V228M40 170V228', METAL, 7),
  ];
  const chair: Item[] = [
    line('M-34 150V178M34 150V178', METAL, 9), fill(rect(-54, 168, 108, 15, 7), '#3F78AF'), fill(rect(-50, 100, 100, 64, 18), '#8FC0EA'), fill(rect(-50, 104, 100, 62, 18), BLUE), fill(rect(-21, 118, 42, 9, 4.5), '#3F78AF'),
  ];
  if (!person) return [{ part: 'behind', items: behind }, { part: 'body', items: chair }];
  const [skin, neck] = SKIN[person.skin], [hair, shine] = HAIR[person.tone], arm = studentArm(0);
  const cap = 'M-42 4C-44 -56 44 -56 42 4C42 20 34 28 24 26Q0 36 -24 26C-34 28 -42 20 -42 4Z', tail = 'M-8 -12C-24 8 -20 56 1 88C20 56 24 8 8 -12Z';
  const styles: Record<Person['hair'], Item[]> = {
    short: [fill(cap, hair)],
    bun: [fill(cap, hair), fill(disc([0, -48], 18), hair), line('M-12 -36Q0 -30 12 -36', CORAL, 5)],
    tail: [fill(cap, hair), { part: 'tail', items: [fill(tail, hair), fill(tail, shine, 0.38), line('M-7 6C-11 26 -8 46 -1 64M5 4C10 22 9 40 5 54', hair, 2.6, 0.7)] }, fill(disc([0, -12], 8), GOLD)],
    long: [fill('M-43 2C-43 -56 43 -56 43 2C46 40 48 70 42 92Q0 104 -42 92C-48 70 -46 40 -43 2Z', hair), line('M-20 26Q-24 58 -20 84M2 30V88M22 26Q27 58 23 84', shine, 3, 0.6)],
  };
  return [
    { part: 'behind', items: [
      ...behind, line('M-19 176V222M19 176V222', NAVY, 21), line('M-22 230h5M17 230h5', INK, 12),
      line('M-60 100L-56 76', skin, 16), line('M-42 60L-61 94', '#EAF2F9', 25),
    ] },
    { part: 'arm', items: [
      { part: 'fore', items: [line(arm.fore, skin, 16)] }, { part: 'palm', items: [fill(arm.palm, skin)] }, { part: 'sleeve', items: [line(arm.sleeve, '#EAF2F9', 25)] },
    ] },
    { part: 'body', items: [
      fill('M-50 120C-55 78 -48 54 -18 46L18 46C48 54 55 78 50 120L45 172H-45Z', 'url(#shirt)'), line('M0 34V47', neck, 26), line('M-19 46Q0 60 19 46', '#CFDFEE', 7),
      { part: 'head', items: [
        fill(disc([-40, 5], 7.5, 9.8), skin), fill(disc([40, 5], 7.5, 9.8), skin), fill(disc([0, 0], 40), skin),
        { part: 'hair', items: [...styles[person.hair], line('M-28 -14Q-20 -32 -2 -35', shine, 7, 0.55)] },
      ] },
      ...chair,
    ] },
  ];
}

function teacher(): Item[] {
  const arm = teacherArm(0);
  return [
    shadow([0, 322], 70, 13), line('M-17 190V306M17 190V306', NAVY, 27), line('M-19 190V306M15 190V306', '#2A4768', 18), line('M-21 316h7M15 316h7', INK, 15),
    { part: 'teacher-fore', items: [line(arm.fore, SKIN[1][0], 17)] }, { part: 'teacher-palm', items: [fill(arm.palm, SKIN[1][0])] }, { part: 'teacher-sleeve', items: [line(arm.sleeve, '#3F78AF', 27)] },
    { part: 'teacher-body', items: [
      fill('M-50 206C-54 130 -58 78 -34 58Q0 44 34 58C58 78 54 130 50 206Q0 220 -50 206Z', 'url(#coat)'), fill('M-17 50L0 118L17 50Q0 60 -17 50Z', WHITE), line('M-18 52L0 122L18 52', '#2F5E8D', 3), line('M0 34V52', SKIN[1][1], 27), line('M46 76L62 132', '#2F5E8D', 27),
      { part: 'teacher-head', items: [
        fill(disc([0, 0], 42), HAIR[1][0]), fill('M-42 0C-44 34 -38 46 -28 44L-22 10ZM42 0C44 34 38 46 28 44L22 10Z', HAIR[1][0]), fill(disc([0, 7], 33), SKIN[1][0]), fill('M-35 2Q-12 -4 -2 -26Q8 -4 35 4L30 -30L-28 -30Z', HAIR[1][0]),
        fill(disc([-13, 9], 3.2) + disc([13, 9], 3.2), INK), line(`${disc([-13, 9], 9.4)}${disc([13, 9], 9.4)}M-3.6 9H3.6`, INK, 2.2), { part: 'teacher-smile', items: [line(arm.smile, INK, 2.6)] },
      ] },
      fill(rect(-26, 122, 60, 78, 7), INK), fill(rect(-21, 127, 50, 68, 4), '#CDE6FB'), line('M-11 144h30M-11 157h30M-11 170h18', BLUE, 4.4), line('M62 138L40 172', SKIN[1][0], 17),
    ] },
  ];
}

const LEAVES = [[-152, 74, 20, '#458C6A'], [-28, 74, 20, '#458C6A'], [-120, 104, 23, '#5DA983'], [-60, 104, 23, '#5DA983'], [-91, 124, 24, '#7CC09B'], [-172, 48, 15, '#5DA983'], [-8, 48, 15, '#5DA983']] as const;
function plant(): Item[] {
  return [
    shadow([0, 2], 40, 9), fill('M-27 -46H27L21 -4Q20 2 14 2H-14Q-20 2 -21 -4Z', '#F0EDE8'), fill('M8 -46H27L21 -4Q20 2 14 2H4Z', '#D5CFC6'), fill(rect(-31, -54, 62, 13, 5), '#F0EDE8'),
    ...LEAVES.map(([degree, length, girth, color]): Item => {
      const turn = degree * Math.PI / 180, x = Math.cos(turn) * length, y = -50 + Math.sin(turn) * length;
      const bend = (side: number) => `${near(x * 0.55 - Math.sin(turn) * girth * side)} ${near(mix(-50, y, 0.55) + Math.cos(turn) * girth * side)}`;
      return { part: 'leaf', items: [fill(`M0 -50Q${bend(1)} ${near(x)} ${near(y)}Q${bend(-1)} 0 -50Z`, color)] };
    }),
  ];
}

// คนมาสายที่ยืนหลังประตู
const LATECOMER: Item[] = [
  line('M-7 -2V-46M7 -2V-46', '#2A4768', 11), fill('M-17 -44C-19 -72 -14 -82 0 -83C14 -82 19 -72 17 -44Z', WHITE), line('M0 -82V-62', '#2A4768', 3.4), line('M14 -74L20 -54', '#EAF2F9', 9), line('M-14 -75L-23 -88L-21 -103', SKIN[0][0], 6.5), line('M-13 -75L-22 -86', '#EAF2F9', 9),
  fill(disc([0, -98], 16.7), HAIR[2][0]), fill(disc([0, -94.5], 13.9), SKIN[0][0]), fill('M-14.4 -97Q-4 -100 2 -109Q7 -100 14.4 -98L12 -106L0 -112L-12 -106Z', HAIR[2][0]), fill(disc([-5, -94], 1.6) + disc([5, -94], 1.6), INK), line('M-3.4 -88.4Q0 -85.4 3.4 -88.4', INK, 1.5),
];

const HAIRS: Person['hair'][] = ['short', 'tail', 'short', 'long', 'bun', 'short', 'long', 'tail'];
// จอแคบหรือจอตั้ง กระดานกว้างเต็มผนัง
const isUpright = (width: number, height: number) => width < 768 || height > width;

// ตำแหน่งของกระดานกับโลโก้ แอปใช้ตรงๆ เว็บตั้งค่าเดียวกันไว้ใน signin.css หน้าจะได้ไม่ขยับตอนโหลด
export function classroomLayout(width: number, height: number, inset = 0) {
  const phone = isUpright(width, height), top = phone ? Math.max(48, height * 0.07) : height * 0.065;
  const size = phone ? Math.min(Math.max(112, width * 0.2), height * 0.135) : Math.max(92, Math.min(150, height * 0.15));
  const logo = { x: (width - size) / 2, y: Math.max(top + (phone ? 10 : 12), inset + 8), size };
  const y = logo.y + size + 17, across = phone ? width - 68 : Math.min(880, width * 0.448);
  return { upright: phone, logo, board: { x: (width - across) / 2, y, width: across, height: Math.max(150, Math.min(phone ? Math.max(206, height * 0.24) : 380, height * (phone ? 0.552 : 0.576) - y)) } };
}

export function drawClassroom(width: number, height: number, board: Box, logo: { x: number; y: number; size: number }) {
  const phone = isUpright(width, height), middle = width / 2, wall = phone ? 24 : width * 0.15, half = middle - wall;
  const top = phone ? Math.max(48, height * 0.07) : height * 0.065, eye = height * 0.36;
  // กระดานสูงขึ้นเมื่อมีข้อความเตือน พื้นห้องจึงเลื่อนลงตาม
  const foot = Math.max(height * (phone ? 0.6 : 0.63), board.y + board.height + height * 0.048), F = foot - eye, ceiling = top - eye;
  const at = (x: number, y: number, depth: number): Point => { const zoom = 1000 / (1000 - depth); return [middle + x * zoom, eye + y * zoom]; };
  const left = (points: readonly Point[]) => points.map(([depth, y]) => at(-half, y, depth)), right = (points: readonly Point[]) => points.map(([depth, y]) => at(half, y, depth));
  const edge = 1000 * (1 - half / middle), deep = 730, dado = F * 0.78, pad = F * 0.035;

  const tiles: string[] = [], step = F * 0.42;
  for (let x = -Math.floor(half / step) * step; x <= half; x += step) tiles.push(path([at(x, F, 0), at(x, F, deep)]));
  for (let depth = 90; depth < 660; depth += 95) tiles.push(path([at(-half, F, depth), at(half, F, depth)]));
  const room: Item[] = [
    fill(`M0 0H${near(width)}V${near(height)}H0Z`, '#F3F8FC'), fill(area([at(-half, F, 0), at(half, F, 0), at(half, F, deep), at(-half, F, deep)]), ROOM.floor), line(tiles.join(''), TILE, 1.4),
    ...([[left, '#CADDEE', '#AECAE3'], [right, '#D3E3F1', '#C6DAEC']] as const).flatMap(([side, color, low]) => [fill(area(side([[0, ceiling], [deep, ceiling], [deep, F], [0, F]])), color), fill(area(side([[0, dado], [deep, dado], [deep, F], [0, F]])), low)]),
    fill(`M${near(wall)} ${near(top)}H${near(width - wall)}V${near(foot)}H${near(wall)}Z`, ROOM.wall), fill(`M${near(wall)} ${near(eye + dado)}H${near(width - wall)}V${near(foot)}H${near(wall)}Z`, '#C6DAEC'),
    ...(phone ? [0] : [-0.56, 0, 0.56]).map((x) => fill(area([[-0.15, 60], [0.15, 60], [0.15, 190], [-0.15, 190]].map(([side, depth]) => at((x + side) * half, ceiling, depth))), WHITE)),
  ];

  // หน้าต่างฝั่งซ้าย
  const [w0, w1, wt, wb] = [edge * 0.14, edge * 0.86, ceiling * 0.72, F * 0.26], pane = left([[w0, wt], [w1, wt], [w1, wb], [w0, wb]]), [outer, inner] = [pane[1][0], pane[0][0]], across = inner - outer, low = pane[3][1], high = pane[0][1], puff = Math.max(9, F * 0.075);
  const tower = (from: number, to: number, y: number) => fill(`M${near(outer + across * from)} ${near(mix(high, low, y))}h${near(across * (to - from))}V${near(low + 200)}h${near(-across * (to - from))}Z`, '#E4EFF8');
  const cloud = (part: string, x: number, y: number, size: number): Group => ({ part, items: [fill(disc([x - puff * size, y], puff * 0.7 * size) + disc([x, y - puff * 0.45 * size], puff * size) + disc([x + puff * 1.1 * size, y], puff * 0.75 * size), WHITE)] });
  const windows = Array.from({ length: 15 }, (_, i) => `M${near(outer + across * (0.09 + i % 3 * 0.1))} ${near(mix(high, low, 0.48 + Math.floor(i / 3) * 0.1))}h${near(across * 0.055)}v${near((low - high) * 0.05)}h${near(-across * 0.055)}Z`).join('');
  room.push({ zone: 'window', items: [
    fill(area(left([[w0 - pad, wt - pad], [w1 + pad, wt - pad], [w1 + pad, wb + pad], [w0 - pad, wb + pad]])), WHITE), fill(area(pane), SKY),
    { clip: area(pane), items: [
      { part: 'sun', items: [fill(disc([(outer + inner) / 2 + across * 0.16, mix(high, low, 0.24)], puff), '#FFE9B0')] }, tower(0.04, 0.4, 0.42), tower(0.52, 0.86, 0.58), fill(windows, PALE),
      cloud('cloud-near', outer - puff * 1.6, mix(high, low, 0.22), 1), cloud('cloud-far', (outer + inner) / 2 + across * 0.24, mix(high, low, 0.34), 0.7),
      fill(disc([outer + across * 0.02, mix(high, low, 1.02)], puff * 1.9) + disc([outer + across * 0.62, mix(high, low, 1.03)], puff * 2.2) + disc([outer + across * 0.96, low], puff * 1.7), '#5DA983'),
    ] },
    line(path(left([[(w0 + w1) / 2, wt], [(w0 + w1) / 2, wb]])) + path(left([[w0, mix(wt, wb, 0.46)], [w1, mix(wt, wb, 0.46)]])), WHITE, Math.max(3, F * 0.026)),
  ] }, { part: 'sunlight', items: [fill(area([at(-half * 0.86, F, 90), at(-half * 0.3, F, 60), at(-half * 0.08, F, 250), at(-half * 0.72, F, 330)]), '#FFF3CF')] });

  // ประตูฝั่งขวา
  const d0 = edge * 0.2, d1 = edge * 0.74, lintel = ceiling * 0.42, way = right([[d0, lintel], [d1, lintel], [d1, F], [d0, F]]), gap = way[1][0] - way[0][0];
  const doorAt = (t: number) => {
    const turn = t * 1.25, leaf = (reach: number, y: number) => at(half - Math.sin(turn) * reach * (d1 - d0) * 0.62, y, d0 + Math.cos(turn) * reach * (d1 - d0));
    return { leaf: area([leaf(0, lintel), leaf(1, lintel), leaf(1, F), leaf(0, F)]), glass: area([leaf(0.28, lintel * 0.55), leaf(0.72, lintel * 0.55), leaf(0.72, F * 0.22), leaf(0.28, F * 0.22)]), knob: disc(leaf(0.86, F * 0.42), Math.max(2.5, F * 0.018)), guest: gap * 1.1 * (1 - Math.max(0, t * 1.5 - 0.5)) };
  };
  const shut = doorAt(0);
  room.push({ zone: 'door', items: [
    fill(area(right([[d0 - pad * 1.3, lintel - pad * 1.4], [d1 + pad * 1.3, lintel - pad * 1.4], [d1 + pad * 1.3, F], [d0 - pad * 1.3, F]])), WHITE), fill(area(way), '#FFF6DF'),
    { clip: area(way), items: [{ part: 'guest', items: [{ at: [mix(way[0][0], way[1][0], 0.52), mix(way[3][1], way[2][1], 0.5), (way[3][1] - way[0][1]) / 122 * 0.8], items: LATECOMER }] }] },
    { part: 'door-leaf', items: [fill(shut.leaf, '#7FAAD2')] }, { part: 'door-glass', items: [fill(shut.glass, SKY)] }, { part: 'door-knob', items: [fill(shut.knob, GOLD)] },
  ] });

  // ---- ที่นั่ง แถวหน้ากระดานก่อน แถวใกล้เราวาดทีหลัง ----
  const unit = (phone ? 0.0015 : 0.00153) * F, spacing = F * (phone ? 0.36 : 0.4), seats: Seat[] = [];
  ([[1.656, 0, phone ? 1 : 2], [2.19, 0.5, 9], [2.88, 0, 9]] as const).forEach(([zoom, offset, most], row) => {
    const reach = Math.min(most, Math.floor((middle / zoom + spacing * 0.25) / spacing));
    for (let column = -reach - (offset ? 1 : 0); column <= reach; column++) {
      const x = (column + offset) * spacing * zoom, i = seats.length;
      if (Math.abs(x) > middle + 40) continue;
      seats.push({
        key: String(i), row, x: middle + x, y: eye + zoom * (F - 230 * unit), scale: unit * zoom,
        person: i * 7 % 9 === 4 ? null : { hair: HAIRS[(i * 5 + row) % 8], skin: (i * 2 + row) % 3, tone: (i + row) % 3 },
        bag: i % 5 === 1 ? ['coral', 'teal', 'gold'][row % 3] : null, desk: ([ 'laptop', 'book', 'book', null] as const)[(i + row) % 4],
      });
    }
  });

  // ---- กระดาน ช่องเช็กชื่ออยู่ซ้าย จอแคบอยู่ล่าง ----
  const boxes: Box[] = [], { x: bx, y: by, width: bw, height: bh } = board, many = seats.length, columns = phone ? many : 4, lines = Math.ceil(many / columns);
  const cell = phone ? Math.min(Math.max(20, bw * 0.035), (bw - 92) / many - 5) : Math.min(26, bw * 0.0355, bh / lines * 0.62), pitch = cell + (phone ? 5 : cell * 0.32), cells = seats.map((seat, i): Group => {
    const x = (phone ? bx + 24 : bx + bw * 0.05) + i % columns * pitch, y = phone ? by + bh - cell - 16 : by + (bh - lines * pitch) / 2 + Math.floor(i / columns) * pitch, q = cell / 30, rim = rect(x, y, cell, cell, 7 * q);
    boxes.push({ x, y, width: cell, height: cell });
    return { zone: 'cell', key: seat.key, items: [
      fill(rim, ROOM.board), line(rim, '#DCEBF8', 1.6, 0.5),
      { part: 'tick', items: seat.person ? [fill(rim, PALE), line(`M${near(x + 8.4 * q)} ${near(y + 15.6 * q)}l${near(4.6 * q)} ${near(4.8 * q)}l${near(9 * q)} ${near(-10 * q)}`, INK, 3.2 * q)] : [line(`M${near(x + 10 * q)} ${near(y + 15 * q)}h${near(10 * q)}`, GOLD, 3.2 * q)] },
    ] };
  });
  // จอกว้างพอเท่านั้นถึงมีที่ให้เส้นกราฟ
  const plot = { x: bx + bw * 0.79, y: by + bh * 0.64, width: bw * 0.155 }, curve = phone || bw < 560 ? [] : Array.from({ length: 36 }, (_, i): Point => [plot.x + i / 35 * plot.width, plot.y - 6 - bh * 0.29 * Math.exp(-(((i - 17) / 6.4) ** 2))]);
  room.push({ zone: 'board', items: [
    fill(rect(bx - 9, by - 5, bw + 18, bh + 22, 14), NAVY, 0.1), fill(rect(bx - 10, by - 10, bw + 20, bh + 20, 14), WHITE), fill(rect(bx, by, bw, bh, 7), ROOM.board),
    ...(curve.length ? [line(`M${near(plot.x - 4)} ${near(plot.y)}h${near(plot.width + 8)}`, '#DCEBF8', 2.4, 0.7), { part: 'curve', items: [line(path(curve), GOLD, 3.4)] }, { part: 'curve-dot', items: [fill(disc([0, 0], 5.4), GOLD)] }] : []),
  ] }, fill(rect(bx + bw * 0.2, by + bh + 9, bw * 0.6, 8, 4), '#C3D3E2'), fill(rect(bx + bw * 0.2, by + bh + 8, bw * 0.6, 5, 2.5), WHITE), line(`M${near(bx + bw * 0.27)} ${near(by + bh + 5)}h26`, CORAL, 6), line(`M${near(bx + bw * 0.27 + 40)} ${near(by + bh + 5)}h20`, GOLD, 6));

  // ตารางเรียนบนผนัง
  const beside = bx - 10 - wall;
  if (beside > 104) {
    const pw = Math.min(150, beside - 44), ph = pw * 0.92, x = wall + (beside - pw) / 2, y = by + 4, cw = (pw - 24) / 5, ch = (ph - 34) / 4;
    room.push({ zone: 'plan', items: [
      fill(rect(x + 2, y + 5, pw, ph, 8), NAVY, 0.1), fill(rect(x, y, pw, ph, 8), WHITE), fill(`M${near(x)} ${near(y + 19)}V${near(y + 8)}Q${near(x)} ${near(y)} ${near(x + 8)} ${near(y)}H${near(x + pw - 8)}Q${near(x + pw)} ${near(y)} ${near(x + pw)} ${near(y + 8)}V${near(y + 19)}Z`, BLUE),
      line([1, 2, 3, 4].map((i) => `M${near(x + 12 + i * cw)} ${near(y + 26)}V${near(y + ph - 8)}`).join(''), TILE, 1.2),
      ...([[0, 0, 2, PALE], [1, 1, 2, '#F0C377'], [2, 0, 1, '#EE9A88'], [2, 2, 2, PALE], [3, 1, 1, '#6DBBAD'], [4, 0, 2, '#F0C377'], [4, 3, 1, PALE], [0, 3, 1, '#EE9A88']] as const).map(([column, row, long, color]): Item => ({ part: 'plan-block', items: [fill(rect(x + 13.5 + column * cw, y + 27 + row * ch, cw - 3, long * ch - 3, 3), color)] })),
    ] });
  }

  // กล้อง จอแคบอยู่ซ้าย มุมขวาเป็นปุ่มเปลี่ยนภาษาของแอป
  const zoom = phone ? 0.52 : Math.max(0.8, Math.min(1.15, F / 240)), aside = width - wall - bx - bw, mount: Point = phone ? [wall + 44, Math.max(top + 58, logo.y + 48)] : [bx + bw + aside * 0.42, top + 62 * zoom];
  const camera: Group = { zone: 'camera', at: [mount[0], mount[1], zoom], items: [
    fill(rect(-17, -58, 34, 14, 5), METAL), line('M0 -46V-24', METAL, 11),
    { part: 'camera-head', items: [
      fill(rect(-47, -30, 94, 62, 18), METAL), fill(rect(-47, -33, 94, 60, 18), '#C9D6E2'), fill(rect(-52, -38, 104, 17, 8), WHITE),
      { part: 'camera-eye', items: [fill(rect(-32, -17, 64, 40, 14), INK)] },
      { part: 'camera-lens', items: [fill(disc([0, 3], 16.5), '#C9D6E2'), fill(disc([0, 3], 12.8), '#4F8FD0'), fill(disc([0, 3], 5.6), INK), fill(disc([-4.6, -2], 3.2), WHITE)] },
    ] },
  ] };
  // กล้องหันไปหาจุดที่มอง คืนมุมเอียง ระยะเลื่อนของเลนส์ และจุดที่ลำแสงออก
  const aim = ([x, y]: Point) => {
    const dx = x - mount[0], dy = y - mount[1], far = Math.hypot(dx, dy) || 1, reach = Math.min(1, far / (F * 0.9)), turn: Point = [dx / far * reach, dy / far * reach];
    return { turn, tip: [mount[0] + turn[0] * 19 * zoom, mount[1] + (turn[1] * 11 + 4) * zoom] as Point };
  };

  const pot = at(-half * (phone ? 0.94 : 0.88), F, 40), tall = phone ? Math.min(F * 0.00212, (foot + F * 0.1 - by - bh + 60) / 366) : F * 0.0036, stand = phone ? width - wall - 34 : Math.min(width - wall - 64 * tall, bx + bw + aside * 0.5);
  return {
    room, camera, cells, boxes, seats, curve, doorAt, aim, rest: [middle, eye + F * 1.9] as Point, spot: F * 0.24,
    logo: { at: [logo.x + logo.size / 2, logo.y + logo.size / 2] as Point, radius: logo.size / 2 },
    window: { width: across, puff },
    plant: { zone: 'plant', at: [pot[0], pot[1], F / (phone ? 400 : 235)], items: plant() } as Group,
    teacher: { zone: 'teacher', at: [stand, foot + F * 0.1 - 322 * tall, tall], items: teacher() } as Group,
    students: seats.map((seat): Group => ({ zone: 'seat', key: seat.key, at: [seat.x, seat.y, seat.scale], items: student(seat) })),
  };
}
export type Classroom = ReturnType<typeof drawClassroom>;
