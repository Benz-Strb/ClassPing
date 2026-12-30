import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, parts, phone, pressBack, run, setStill, startClock, turnApp, wait } from '../testing/phone';
import type { Me } from '../lib/types';

const live = vi.hoisted(() => ({ asked: [] as string[], news: false }));
const bars = vi.hoisted(() => ({ show: vi.fn(), away: null }));
vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  const real = await reactNative();
  return { ...real, View: part('View'), Animated: { ...real.Animated, View: part('Animated.View') } };
});
const screen = vi.hoisted(() => (...names: string[]) => async () => {
  const { part } = await import('../testing/phone');
  return Object.fromEntries(names.map(name => [name, part(name)]));
});
vi.mock('react-native-svg', async () => ({ ...await screen('Defs', 'LinearGradient', 'Rect', 'Stop')(), default: (await import('../testing/phone')).part('Svg') }));
vi.mock('./TimetableScreen', screen('TimetableScreen'));
vi.mock('./CoursesScreen', screen('CoursesScreen'));
vi.mock('./CourseDetail', screen('CourseDetail'));
vi.mock('./UploadScreen', screen('UploadScreen'));
vi.mock('./LeaveScreen', screen('LeaveScreen'));
vi.mock('./AccountScreen', screen('AccountScreen'));
vi.mock('../ui/primitives', screen('Pressable', 'Text'));
vi.mock('../ui/TopBlur', screen('Behind', 'TopBlur'));
vi.mock('../ui/StudentTabBar', async () => ({ ...await screen('StudentTabBar')(), TABS: ['home', 'courses', 'leave', 'account'].map(key => ({ key })), tabBarSpace: () => 60 }));
vi.mock('../ui/Bars', async () => ({ ...await screen('BarsProvider')(), useHidingBars: () => bars }));
vi.mock('../ui/screen', () => ({ useInsets: () => phone.insets, useScreenSize: () => ({ width: phone.width, height: phone.height }) }));
vi.mock('../ui/theme', () => ({ layout: { tablet: 768 }, themed: () => () => ({}), useTheme: () => ({ workspace: {}, colors: {} }) }));
vi.mock('../ui/motion', async original => ({ ...await original<object>(), ...await screen('Scene', 'Covered')() }));
vi.mock('../lib/preferences', () => ({ useT: () => (text: string) => text }));
vi.mock('../lib/live', () => ({ LIVE_MS: 60_000, hasNews: async (tab: string) => { live.asked.push(tab); return live.news; } }));
vi.mock('../lib/prepare', () => ({ prepareTabs: async () => {} }));
const { StudentNavigator } = await import('./StudentNavigator');

type Go = (...input: unknown[]) => void;
interface Scene { shown: boolean; from: number; side?: number; layer?: string | false; children: { type: { displayName: string } } | (false | { type: { displayName: string } })[] }
const COURSE = { id: 'c1' };
const me = { pdpaConsentAt: '2026-01-01' } as Me;

async function openApp(more: { startTab?: 'home' | 'courses'; face?: { complete: boolean } } = {}) {
  const calls: string[] = [];
  await mount(() => null, {}, () => element({ calls, ...more }));
  await wait(20);
  const on = (name: string) => parts<Record<string, unknown>>(name)[0];
  // เรียกของที่หน้าจอนั้นจะเรียก แล้วรอหน้าเลื่อนจนนิ่ง
  const call = async (name: string, action: string, ...input: unknown[]) => { run(() => (on(name)[action] as Go)(...input)); await wait(700); };
  return {
    calls, on, call,
    tab: () => on('StudentTabBar').tab,
    scenes: () => parts<Scene>('Scene').map(({ children, ...scene }) => ({ ...scene, page: [children].flat().find(child => child && typeof child === 'object')!.type.displayName })),
    // หน้าที่เห็นอยู่ มีได้หน้าเดียว
    seen() { return this.scenes().filter(({ shown }) => shown).map(({ page }) => page).join(', '); },
    go: (tab: string) => call('StudentTabBar', 'onNavigate', tab),
    back: async () => { const taken = pressBack(); await wait(700); return taken; },
  };
}
const element = ({ calls, startTab = 'home', face = { complete: true } }: { calls: string[]; startTab?: 'home' | 'courses'; face?: { complete: boolean } }) =>
  createElement(StudentNavigator, { me, face: face as never, startTab, onEnroll: from => calls.push(`ลงทะเบียน ${from}`), onRefresh: () => calls.push('ดึงบัญชี'), onSignOut: () => calls.push('ออก') });

beforeEach(() => { startClock(); setStill(false); Object.assign(live, { asked: [], news: false }); bars.show.mockClear(); Object.assign(phone, { width: 400, height: 800 }); });

it('ปุ่มย้อนกลับของ Android ปิดหน้าซ้อนก่อน แล้วกลับหน้าแรก อยู่หน้าแรกแล้วปล่อยให้แอปปิด', async () => {
  const app = await openApp();
  await app.go('courses');
  await app.call('CoursesScreen', 'onOpen', COURSE);
  expect(app.on('CoursesScreen').opened).toEqual(COURSE);
  expect(app.on('StudentTabBar').covered).toBe(true);
  expect(await app.back()).toBe(true);
  expect([app.tab(), app.on('CoursesScreen').opened, app.on('StudentTabBar').covered]).toEqual(['courses', null, false]);
  expect(await app.back()).toBe(true);
  expect(app.tab()).toBe('home');
  expect(await app.back()).toBe(false);
  expect(app.tab()).toBe('home');
});

it('เห็นทีละหน้าเดียวเสมอ เปิดลึกเข้าไปมาจากขวา ย้อนกลับมาจากซ้าย', async () => {
  const app = await openApp();
  // เตรียมทุกแท็บไว้ แต่เห็นแค่หน้าแรก
  expect(app.scenes().map(({ page }) => page)).toEqual(['TimetableScreen', 'CoursesScreen', 'LeaveScreen', 'AccountScreen']);
  expect(app.seen()).toBe('TimetableScreen');
  const steps: [string, () => Promise<unknown>, string, number][] = [
    ['เปิดวิชา', () => app.call('TimetableScreen', 'onOpenCourse', COURSE), 'CourseDetail', 1],
    ['ไปแท็บการลา', () => app.go('leave'), 'LeaveScreen', 1],
    ['เขียนใบลา', () => app.call('LeaveScreen', 'onWrite'), 'LeaveScreen', 1],
    ['ไปแท็บรายวิชา', () => app.go('courses'), 'CoursesScreen', -1],
    ['กลับไปวิชาที่ค้างไว้', () => app.go('home'), 'CourseDetail', -1],
    ['ย้อนกลับ', () => app.back(), 'TimetableScreen', -1],
    ['ไปบัญชี', () => app.go('account'), 'AccountScreen', 1],
    ['จัดการตาราง', () => app.call('AccountScreen', 'onUpload'), 'UploadScreen', 1],
    ['ออกจากจัดการตาราง', () => app.back(), 'AccountScreen', -1],
  ];
  for (const [name, step, page, from] of steps) {
    await step();
    expect([name, app.seen()]).toEqual([name, page]);
    expect([name, app.scenes().find(({ shown }) => shown)!.from]).toEqual([name, from]);
    // ไม่ได้ปัดอยู่ ไม่มีหน้าไหนรออยู่ข้างๆ
    expect(app.scenes().filter(({ side }) => side).map(({ page }) => page)).toEqual([]);
  }
});

it('มีหน้าซ้อนอยู่ หน้าเดิมรออยู่ข้างใต้หน้าเดียว และเมนูล่างถูกบังไปด้วย', async () => {
  const app = await openApp();
  const under = () => app.scenes().filter(({ layer }) => layer === 'under').map(({ page }) => page);
  expect(under()).toEqual([]);
  await app.call('TimetableScreen', 'onOpenCourse', COURSE);
  expect([under(), app.on('StudentTabBar').covered]).toEqual([['TimetableScreen'], true]);
  await app.go('courses');
  expect([under(), app.on('StudentTabBar').covered]).toEqual([[], false]);
});

it('จอกว้างเมนูอยู่ด้านข้าง เนื้อหาไม่ต้องเผื่อที่ให้เมนูล่าง', async () => {
  for (const [width, height, wide] of [[400, 800, false], [599, 400, false], [600, 599, true], [600, 600, false], [767, 1000, false], [768, 1000, true]] as const) {
    startClock();
    Object.assign(phone, { width, height });
    const app = await openApp();
    expect([width, height, app.on('StudentTabBar').wide, app.on('BarsProvider').bottom]).toEqual([width, height, wide, wide ? 0 : 60]);
  }
});

it('แต่ละแท็บจำหน้าที่เปิดค้างไว้ กดแท็บเดิมซ้ำคือปิด ไม่มีหน้าซ้อนแล้วเลื่อนขึ้นบนสุด', async () => {
  const app = await openApp();
  await app.call('TimetableScreen', 'onOpenCourse', COURSE);
  expect(app.on('CourseDetail').course).toEqual(COURSE);
  await app.go('leave');
  await app.call('LeaveScreen', 'onWrite');
  expect(app.on('LeaveScreen').writing).toBe(true);
  await app.go('home');
  expect(app.on('CourseDetail').course).toEqual(COURSE);
  await app.go('home');
  expect(app.on('CourseDetail')).toBeUndefined();
  const top = app.on('BarsProvider').toTop as number;
  await app.go('home');
  expect(app.on('BarsProvider').toTop).toBe(top + 1);
  await app.go('leave');
  expect(app.on('LeaveScreen').writing).toBe(true);
  // ส่งใบลาเสร็จตอนอยู่หน้าอื่นแล้ว ฟอร์มปิดโดยไม่พากลับไป
  await app.go('courses');
  await app.call('LeaveScreen', 'onClose');
  expect([app.tab(), app.on('LeaveScreen').writing]).toEqual(['courses', false]);
  await app.go('leave');
  await app.call('LeaveScreen', 'onWrite');
  await app.call('LeaveScreen', 'onClose');
  expect([app.tab(), app.on('LeaveScreen').writing]).toEqual(['leave', false]);
});

it('หน้าแรกพาไปรายวิชาทั้งหมดและบัญชีได้ วิชาที่เปิดค้างในแท็บรายวิชาปิดให้', async () => {
  const app = await openApp({ startTab: 'courses' });
  expect(app.tab()).toBe('courses');
  await app.call('CoursesScreen', 'onOpen', COURSE);
  await app.go('home');
  await app.call('TimetableScreen', 'onOpenCourses');
  expect([app.tab(), app.on('CoursesScreen').opened]).toEqual(['courses', null]);
  await app.call('CoursesScreen', 'onOpenAccount');
  expect(app.tab()).toBe('account');
  await app.go('home');
  await app.call('TimetableScreen', 'onOpenAccount');
  expect(app.tab()).toBe('account');
});

it('เข้าร่วมวิชาจากตารางแล้วเปลี่ยนเป็นหน้าวิชาจริง ปิดหน้านั้นไปก่อนก็ไม่เปิดขึ้นมาอีก', async () => {
  const app = await openApp();
  await app.call('TimetableScreen', 'onOpenCourse', { uploaded: 'GE101' });
  const replace = app.on('CourseDetail').onReplace as Go;
  await app.call('CourseDetail', 'onReplace', COURSE);
  expect(app.on('CourseDetail').course).toEqual(COURSE);
  await app.back();
  run(() => replace(COURSE));
  await wait(700);
  expect(app.on('CourseDetail')).toBeUndefined();
});

it('ออกจากหน้าอัปโหลดแล้วล้างทิ้ง ยกเว้นยังอ่านหรือบันทึกค้างอยู่', async () => {
  const app = await openApp();
  await app.call('TimetableScreen', 'onUpload');
  expect(app.on('UploadScreen')).toBeDefined();
  await app.back();
  expect(app.on('UploadScreen')).toBeUndefined();
  await app.go('account');
  await app.call('AccountScreen', 'onUpload');
  (app.on('UploadScreen').working as { current: boolean }).current = true;
  await app.back();
  expect(app.tab()).toBe('account');
  expect(app.on('UploadScreen')).toBeDefined();
});

it('กลับมาที่แอปแล้วโหลดใหม่ อยู่เบื้องหลังไม่โหลด', async () => {
  const app = await openApp();
  const tick = () => app.on('TimetableScreen').refreshTick as number;
  const first = tick();
  const asked = app.calls.length;
  turnApp('background');
  await wait(100);
  expect(tick()).toBe(first);
  // พักหน้าจอไว้ไม่ถามเซิร์ฟเวอร์
  await wait(300_000);
  expect(live.asked).toEqual([]);
  turnApp('active');
  await wait(100);
  expect(tick()).toBe(first + 1);
  expect(app.calls.length).toBe(asked + 1);
  // หน้าบัญชีก็ดึงสถานะใบหน้าใหม่ครั้งเดียว
  await app.go('account');
  const before = app.calls.filter(call => call === 'ดึงบัญชี').length;
  expect(before).toBeGreaterThan(0);
  turnApp('active');
  await wait(100);
  expect(app.calls.filter(call => call === 'ดึงบัญชี').length).toBe(before + 1);
});

it.each(['home', 'courses', 'leave', 'account'])('กลับเข้าแอปที่แท็บ %s แล้วเช็กสถานะใบหน้าใหม่ เผื่อแอดมินรีเซ็ตไป', async tab => {
  const app = await openApp();
  await app.go(tab);
  const asked = () => app.calls.filter(call => call === 'ดึงบัญชี').length;
  const before = asked();
  turnApp('background');
  await wait(20);
  expect(asked()).toBe(before);
  turnApp('active');
  await wait(20);
  expect(asked()).toBeGreaterThan(before);
});

it('เลือกไฟล์จากนอกแอปแล้วกลับมา ฟอร์มลากับหน้าอัปโหลดที่ทำค้างไว้ไม่ถูกพาไปหน้าอื่น', async () => {
  const app = await openApp();
  const back = async () => { const before = app.calls.length; turnApp('background'); turnApp('active'); await wait(20); return app.calls.slice(before); };
  await app.go('leave');
  await app.call('LeaveScreen', 'onWrite');
  expect(await back()).toEqual([]);
  await app.go('home');
  await app.call('TimetableScreen', 'onUpload');
  expect(await back()).toEqual([]);
});

it('ถามผลใหม่นาทีละครั้งตามแท็บที่เปิด มีของใหม่ถึงโหลด ระหว่างเขียนใบลาไม่ถาม', async () => {
  const app = await openApp();
  const tick = () => app.on('TimetableScreen').refreshTick as number;
  const first = tick();
  await wait(60_000);
  expect([live.asked, tick()]).toEqual([['home'], first]);
  live.news = true;
  await wait(60_000);
  expect([live.asked, tick()]).toEqual([['home', 'home'], first + 1]);
  live.asked = [];
  await app.go('leave');
  await wait(60_000);
  expect(live.asked).toEqual(['leave']);
  await app.call('LeaveScreen', 'onWrite');
  await wait(180_000);
  expect(live.asked).toEqual(['leave']);
});

it('ลงทะเบียนใบหน้าไม่ครบ มีปุ่มพาไปลงทะเบียนและจำแท็บที่กดมา ครบแล้วไม่มี', async () => {
  const app = await openApp({ face: { complete: false } });
  await app.go('account');
  const banner = app.on('AccountScreen').banner as { props: { children: { props: { onPress?: () => void } }[] } };
  run(() => banner.props.children[1].props.onPress!());
  expect(app.calls).toContain('ลงทะเบียน account');
  startClock();
  const done = await openApp();
  expect(done.on('TimetableScreen').banner).toBe(false);
});
