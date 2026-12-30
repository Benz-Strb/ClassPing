import { createElement, type ReactElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, now, part, parts, phone, setStill, startClock, wait } from '../testing/phone';

const look = vi.hoisted(() => ({ scheme: 'light', lang: 'th', shots: [] as { resolve: (uri: string | null) => void; reject: (cause: Error) => void }[] }));
vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  return { ...real, View: part('View'), Image: part('Image'), Animated: { ...real.Animated, View: part('Animated.View') } };
});
vi.mock('@react-native-masked-view/masked-view', async () => ({ default: (await import('../testing/phone')).part('Masked') }));
vi.mock('../lib/preferences', () => ({ setScheme: (to: string) => { look.scheme = to; }, setLang: (to: string) => { look.lang = to; }, useScheme: () => look.scheme }));
vi.mock('./snapshot', () => ({ takeSnapshot: () => new Promise((resolve, reject) => { look.shots.push({ resolve, reject }); }) }));
vi.mock('./screen', () => ({ setRoot() {}, useScreenSize: () => ({ width: phone.width, height: phone.height }) }));

const { useReducedMotion } = await import('./motion');
type Stage = typeof import('./LookChange');
// แบบของแต่ละเครื่องเลือกตั้งแต่เปิดไฟล์ จึงเปิดคนละรอบ
const load = async (os: 'android' | 'ios'): Promise<Stage> => {
  phone.os = os;
  // @ts-expect-error ?ios ทำให้ได้ไฟล์เดิมอีกชุด
  return os === 'ios' ? import('./LookChange.tsx?ios') : import('./LookChange');
};

type Style = Record<string, unknown>;
const flat = (style: unknown): Style => Object.assign({}, ...[style].flat(9).filter(Boolean) as Style[]);
const frame = () => wait(16);

async function openStage(os: 'android' | 'ios') {
  const { LookStage, changeLook } = await load(os);
  // หน้าจริงมีปุ่มที่ดูค่าลดการเคลื่อนไหวอยู่เสมอ
  const page = await mount(useReducedMotion, {} as never, screen => createElement(LookStage, { style: {}, children: createElement(part('Page'), {}, screen) }));
  await wait(16);
  return {
    changeLook, unmount: page.unmount,
    shot: async (uri: string | null = 'data:old', at = look.shots.length - 1) => { look.shots[at].resolve(uri); await wait(0); },
    old: () => parts<{ source: { uri: string }; onLoad: () => void; style: unknown }>('Image').map(({ source }) => source.uri),
    loaded: async () => { parts<{ onLoad: () => void }>('Image')[0].onLoad(); await wait(0); },
  };
}
const CENTER = { x: 300, y: 100 };
const corners = () => [[0, 0], [phone.width, 0], [0, phone.height], [phone.width, phone.height]];
const farthest = () => Math.max(...corners().map(([x, y]) => Math.hypot(x - CENTER.x, y - CENTER.y)));

beforeEach(() => { startClock(); setStill(false); Object.assign(look, { scheme: 'light', lang: 'th', shots: [] }); });

it('Android หน้าใหม่ขยายเป็นวงจากจุดที่กด หน้าไม่ขยับตาม และเอาภาพเก่าออกเมื่อเต็มจอ', async () => {
  const { changeLook, shot, old, loaded } = await openStage('android');
  changeLook({ scheme: 'dark' }, CENTER);
  await shot();
  // ภาพหน้าเดิมต้องขึ้นจอและบังอยู่ก่อน ค่อยเปลี่ยนสีข้างใต้
  expect(old()).toEqual(['data:old']);
  expect(flat(parts('Image')[0].style).zIndex).toBe(1);
  expect(look.scheme).toBe('light');
  await loaded();
  await frame();
  expect(look.scheme).toBe('dark');
  await frame();
  const [circle, inside] = parts('Animated.View').map(({ style }) => flat(style)).filter(style => style.transform).sort((a, b) => Number(!!b.borderRadius) - Number(!!a.borderRadius));
  const radius = circle.borderRadius as number;
  // วงมีจุดกลางตรงที่กด และเต็มที่แล้วพ้นทุกมุมจอ
  expect([(circle.left as number) + radius, (circle.top as number) + radius]).toEqual([CENTER.x, CENTER.y]);
  expect([circle.width, circle.height]).toEqual([radius * 2, radius * 2]);
  expect(radius).toBeGreaterThan(farthest());
  // หน้าข้างในอยู่ตรงกับจอพอดี
  expect([(circle.left as number) + (inside.left as number), (circle.top as number) + (inside.top as number)]).toEqual([0, 0]);
  expect([inside.width, inside.height, inside.transformOrigin]).toEqual([phone.width, phone.height, [CENTER.x, CENTER.y, 0]]);
  expect(flat(parts('Image')[0].style).zIndex).toBeUndefined();
  const scale = (style: Style) => now((style.transform as { scale: unknown }[])[0].scale);
  expect(scale(circle)).toBeLessThan(0.02);
  let before = scale(circle);
  for (let step = 0; step < 5; step += 1) {
    await wait(100);
    expect(scale(circle)).toBeGreaterThan(before);
    expect(scale(circle) * scale(inside)).toBeCloseTo(1, 5);
    before = scale(circle);
  }
  expect(old()).toHaveLength(1);
  await wait(400);
  expect(old()).toEqual([]);
  expect(parts('Animated.View').some(({ style }) => flat(style).borderRadius)).toBe(false);
});

it('iPhone เจาะภาพหน้าเดิมเป็นวงจากจุดที่กด กว้างขึ้นจนพ้นจอ', async () => {
  const { changeLook, shot, old, loaded } = await openStage('ios');
  changeLook({ scheme: 'dark' }, CENTER);
  await shot();
  const hole = () => {
    const mask = (parts<{ maskElement: ReactElement<{ style: unknown }> }>('Masked')[0]).maskElement;
    const image = flat(mask.props.style).backgroundImage as string | undefined;
    if (!image) return 0;
    expect(image).toContain(`at ${CENTER.x}px ${CENTER.y}px`);
    const [, soft, hard] = image.match(/#00000000 ([\d.]+)px, #000000FF ([\d.]+)px/)!;
    expect(Number(soft)).toBe(Math.max(0, Number(hard) - 36));
    return Number(hard);
  };
  // ยังไม่เจาะจนกว่าหน้าข้างใต้จะเปลี่ยนแล้ว
  expect(hole()).toBe(0);
  await loaded();
  expect(look.scheme).toBe('light');
  await frame();
  expect(look.scheme).toBe('dark');
  let before = 0;
  for (let step = 0; step < 6; step += 1) { await wait(100); expect(hole()).toBeGreaterThan(before); before = hole(); }
  expect(old()).toHaveLength(1);
  await wait(100);
  expect(hole() - 36).toBeGreaterThan(farthest() - 40);
  await wait(100);
  expect(old()).toEqual([]);
});

for (const os of ['android', 'ios'] as const) it(`เปลี่ยนภาษา หน้าเดิมจางหายทั้งหน้า (${os})`, async () => {
  const { changeLook, shot, old, loaded } = await openStage(os);
  changeLook({ lang: 'zh' });
  await shot();
  const opacity = () => now(parts('Animated.View').map(({ style }) => flat(style)).find(style => 'opacity' in style)!.opacity);
  await wait(300);
  expect([look.lang, opacity()]).toEqual(['th', 1]);
  await loaded();
  await wait(32);
  expect(look.lang).toBe('zh');
  await wait(130);
  expect(opacity()).toBeLessThan(0.7);
  expect(opacity()).toBeGreaterThan(0.2);
  await wait(200);
  expect(old()).toEqual([]);
});

it('จับภาพหน้าเดิมไม่ได้หรือช้าเกินไป ก็ยังเปลี่ยนให้ ภาพที่มาช้าไม่ขึ้นมาบัง', async () => {
  const { changeLook, shot, old } = await openStage('android');
  changeLook({ scheme: 'dark' }, CENTER);
  look.shots[0].reject(new Error('จับภาพไม่ได้'));
  await wait(0);
  expect([look.scheme, old()]).toEqual(['dark', []]);
  changeLook({ scheme: 'light' }, CENTER);
  await wait(790);
  expect(look.scheme).toBe('dark');
  await wait(20);
  expect(look.scheme).toBe('light');
  await shot('data:late');
  expect(old()).toEqual([]);
  // เปลี่ยนเสร็จแล้ว ตัวจับเวลาของรอบก่อนไม่มายุ่งกับรอบใหม่
  changeLook({ lang: 'en' });
  await shot(null);
  expect(look.lang).toBe('en');
  await wait(1000);
  expect([look.scheme, look.lang]).toEqual(['light', 'en']);
});

it('กดซ้ำระหว่างรอภาพ จับภาพครั้งเดียว โหมดสลับจากที่กดไว้ ภาษาใช้อันล่าสุด', async () => {
  const { changeLook, shot, loaded } = await openStage('android');
  changeLook({ scheme: 'dark' }, CENTER);
  // หน้าจอยังเป็นโหมดสว่าง ปุ่มจึงขอโหมดมืดซ้ำ ทั้งที่ผู้ใช้ตั้งใจกดกลับ
  changeLook({ scheme: 'dark' }, CENTER);
  changeLook({ lang: 'en' });
  changeLook({ lang: 'zh' });
  expect(look.shots).toHaveLength(1);
  await shot();
  await loaded();
  await frame();
  expect([look.scheme, look.lang]).toEqual(['light', 'zh']);
  changeLook({ scheme: 'dark' }, CENTER);
  changeLook({ scheme: 'dark' }, CENTER);
  changeLook({ scheme: 'dark' }, CENTER);
  await shot(null);
  expect(look.scheme).toBe('dark');
});

it('ลดการเคลื่อนไหวไว้ หรือหน้าถูกปิดไปแล้ว เปลี่ยนทันทีไม่ต้องจับภาพ', async () => {
  const { changeLook, unmount } = await openStage('android');
  setStill(true);
  changeLook({ scheme: 'dark', lang: 'en' }, CENTER);
  expect([look.scheme, look.lang, look.shots.length]).toEqual(['dark', 'en', 0]);
  setStill(false);
  await unmount();
  changeLook({ scheme: 'light' }, CENTER);
  expect([look.scheme, look.shots.length]).toEqual(['light', 0]);
});
