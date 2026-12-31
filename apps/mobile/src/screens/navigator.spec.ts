import { act, createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { finger, mount, parts, phone, pressBack, run, setStill, startClock, turnApp, wait, watchDrawn } from '../testing/phone';
import type { Me } from '../lib/types';

const live = vi.hoisted(() => ({ asked: [] as string[], news: false }));
const push = vi.hoisted(() => ({ state: 'none', registered: [] as string[], stopped: 0, expired: 0, lang: 'th', listener: {} as { onTap: (tapped: object) => void; onArrive: () => void } }));
const signal = vi.hoisted(() => ({ of: [] as string[], stopped: 0, news: () => {} }));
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
vi.mock('./NoticesScreen', screen('NoticesScreen'));
vi.mock('./NoticeSettingsScreen', screen('NoticeSettingsScreen'));
vi.mock('../ui/PushCard', screen('PushCard'));
vi.mock('../ui/PageEdge', screen('PageEdge'));
vi.mock('../lib/api', () => ({}));
vi.mock('../lib/memory', () => ({ expireResponses: () => { push.expired += 1; } }));
vi.mock('../lib/push', () => ({
  pushState: async () => push.state, askPush: async () => push.state = 'on', registerDevice: async (lang: string) => { push.registered.push(lang); },
  watchPush: (listener: typeof push.listener) => { push.listener = listener; return () => { push.stopped += 1; }; },
}));
vi.mock('../lib/signal', () => ({ watchNews: (userId: string, onNews: () => void) => { signal.of.push(userId); signal.news = onNews; return () => { signal.stopped += 1; }; } }));
vi.mock('../ui/primitives', screen('Pressable', 'Text'));
vi.mock('../ui/TopBlur', screen('Behind', 'TopBlur'));
vi.mock('../ui/StudentTabBar', async () => ({ ...await screen('StudentTabBar')(), TABS: ['home', 'courses', 'leave', 'account'].map(key => ({ key })), tabBarSpace: () => 60 }));
vi.mock('../ui/Bars', async () => ({ ...await screen('BarsProvider')(), useHidingBars: () => bars }));
vi.mock('../ui/screen', () => ({ useInsets: () => phone.insets, useScreenSize: () => ({ width: phone.width, height: phone.height }) }));
vi.mock('../ui/theme', () => { const styles = {}, theme = { workspace: {}, colors: {} }; return { layout: { tablet: 768 }, themed: () => () => styles, useTheme: () => theme }; });
vi.mock('../ui/motion', async original => ({ ...await original<object>(), ...await screen('Scene', 'Covered')() }));
vi.mock('../lib/preferences', () => { const t = (text: string) => text; return { useT: () => t, useLang: () => push.lang }; });
vi.mock('../lib/live', () => ({ LIVE_MS: 60_000, hasNews: async (tab: string) => { live.asked.push(tab); return live.news; } }));
vi.mock('../lib/prepare', () => ({ prepareTabs: async () => {} }));
const { StudentNavigator } = await import('./StudentNavigator');

type Go = (...input: unknown[]) => void;
interface Scene { shown: boolean; change: { from: number; above: boolean }; side?: number; layer?: string | false; children: { type: { displayName: string } } | (false | { type: { displayName: string } })[] }
const COURSE = { id: 'c1' };

interface Options { startTab?: 'home' | 'courses'; face?: { complete: boolean }; consent?: string | null }
async function openApp(more: Options = {}) {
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
const element = ({ calls, startTab = 'home', face = { complete: true }, consent = '2026-01-01' }: Options & { calls: string[] }) =>
  createElement(StudentNavigator, { me: { id: 'u1', pdpaConsentAt: consent } as Me, face: face as never, startTab, onEnroll: from => calls.push(`ลงทะเบียน ${from}`), onRefresh: () => calls.push('ดึงบัญชี'), onSignOut: () => calls.push('ออก') });

beforeEach(() => { startClock(); setStill(false); Object.assign(live, { asked: [], news: false }); Object.assign(push, { state: 'none', registered: [], stopped: 0, expired: 0, lang: 'th' }); bars.show.mockClear(); Object.assign(signal, { of: [], stopped: 0 }); Object.assign(phone, { width: 400, height: 800 }); });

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
    ['ตั้งค่าแจ้งเตือน', () => app.call('AccountScreen', 'onNotices'), 'NoticeSettingsScreen', 1],
    ['ไปรายวิชาทั้งที่เปิดค้างไว้', () => app.go('courses'), 'CoursesScreen', -1],
    ['กลับมายังอยู่หน้าเดิม', () => app.go('account'), 'NoticeSettingsScreen', 1],
    ['ออกจากตั้งค่าแจ้งเตือน', () => app.back(), 'AccountScreen', -1],
  ];
  for (const [name, step, page, from] of steps) {
    await step();
    expect([name, app.seen()]).toEqual([name, page]);
    expect([name, app.scenes().find(({ shown }) => shown)!.change.from]).toEqual([name, from]);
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
  expect(done.on('AccountScreen').banner).toBe(false);
});

it('เปิดรายการแจ้งเตือนจากหน้าแรก กดเรื่องใบลาแล้วย้อนกลับ ได้กลับมาที่รายการ แล้วค่อยกลับหน้าแรก', async () => {
  const app = await openApp();
  await app.call('TimetableScreen', 'onOpenNotices');
  expect([app.seen(), app.on('NoticesScreen').active, app.on('StudentTabBar').covered]).toEqual(['NoticesScreen', true, true]);
  await app.call('NoticesScreen', 'onOpen', 'leave');
  expect([app.seen(), app.on('NoticesScreen').active]).toEqual(['LeaveScreen', false]);
  await app.back();
  expect(app.seen()).toBe('NoticesScreen');
  // iPhone กับคนที่ไม่ได้เปิดแจ้งเตือน หน้าแรกยังเป็นตารางก่อนเปลี่ยน ต้องโหลดใหม่
  const tick = app.on('TimetableScreen').refreshTick as number;
  await app.call('NoticesScreen', 'onOpen', 'home');
  expect([app.seen(), app.on('NoticesScreen')]).toEqual(['TimetableScreen', undefined]);
  expect([app.on('TimetableScreen').refreshTick, push.expired]).toEqual([tick + 1, 2]);
});

it('เปิดวิชาจากรายการแจ้งเตือนอยู่ ปุ่มย้อนกลับของเครื่องปิดวิชาก่อน ไม่ปิดรายการ', async () => {
  const app = await openApp();
  await app.call('TimetableScreen', 'onOpenNotices');
  const closed = vi.fn();
  const inner = app.on('NoticesScreen').inner as { current: (() => void) | null };
  inner.current = closed;
  // ปัดกลับก็เป็นของวิชาที่อยู่ข้างใน
  const swipes = () => { const touch = finger(parts<Record<string, unknown>>('View').find(view => view.onMoveShouldSetResponder)!, 40).move(60); const { owns } = touch; touch.steal(); return owns; };
  expect(swipes()).toBe(false);
  expect(await app.back()).toBe(true);
  expect([closed.mock.calls.length, app.seen()]).toEqual([1, 'NoticesScreen']);
  // ไปแท็บอื่นแล้ว ปุ่มย้อนกลับเป็นของแท็บนั้น
  await app.call('NoticesScreen', 'onOpen', 'leave');
  await app.call('LeaveScreen', 'onWrite');
  await app.back();
  expect([closed.mock.calls.length, app.on('LeaveScreen').writing]).toEqual([1, false]);
  await app.go('home');
  inner.current = null;
  expect(swipes()).toBe(true);
  await wait(700);
  await app.back();
  expect(app.seen()).toBe('TimetableScreen');
});

it('กดข้อความที่เด้ง ไปหน้าของเรื่องนั้นพร้อมโหลดใหม่ ใบลาที่เขียนค้างไว้ไม่หาย', async () => {
  const app = await openApp();
  await app.go('leave');
  await app.call('LeaveScreen', 'onWrite');
  const tick = app.on('TimetableScreen').refreshTick as number;
  run(() => push.listener.onTap({ kind: 'exam', courseId: 'c1' }));
  await wait(700);
  expect([app.tab(), app.on('CourseDetail').course, app.on('LeaveScreen').writing]).toEqual(['home', COURSE, true]);
  expect([app.on('TimetableScreen').refreshTick, push.expired]).toEqual([tick + 1, 1]);
  run(() => push.listener.onTap({ kind: 'class', courseId: 'c1' }));
  await wait(700);
  expect([app.seen(), app.on('CourseDetail')]).toEqual(['TimetableScreen', undefined]);
  run(() => push.listener.onTap({ kind: 'leave', courseId: null }));
  await wait(700);
  expect([app.tab(), app.on('LeaveScreen').writing]).toEqual(['leave', true]);
});

it('มีข้อความเด้งตอนเปิดแอปอยู่ หน้าที่เปิดอยู่โหลดใหม่แต่ไม่ถูกพาไปไหน', async () => {
  const app = await openApp();
  await app.go('courses');
  const tick = app.on('TimetableScreen').refreshTick as number;
  run(() => push.listener.onArrive());
  await wait(20);
  expect([app.tab(), app.on('TimetableScreen').refreshTick, push.expired]).toEqual(['courses', tick + 1, 1]);
});

it('ได้สัญญาณสดว่ามีเรื่องใหม่ โหลดใหม่ทันที ข้อความที่เด้งตามมาไม่โหลดซ้ำ', async () => {
  const app = await openApp();
  await app.call('TimetableScreen', 'onOpenNotices');
  const tick = app.on('TimetableScreen').refreshTick as number;
  expect(signal.of).toEqual(['u1']);
  run(() => signal.news());
  await wait(1000);
  run(() => push.listener.onArrive());
  await wait(20);
  expect([app.seen(), app.on('NoticesScreen').refreshTick, push.expired]).toEqual(['NoticesScreen', tick + 1, 1]);
  // สัญญาณใหม่ไม่ถูกข้าม และข้อความที่เด้งโดยไม่มีสัญญาณมาก่อนยังโหลดให้
  run(() => signal.news());
  await wait(20);
  expect([app.on('TimetableScreen').refreshTick, push.expired]).toEqual([tick + 2, 2]);
  await wait(10_000);
  run(() => push.listener.onArrive());
  await wait(20);
  expect([app.on('TimetableScreen').refreshTick, push.expired]).toEqual([tick + 3, 3]);
  run(() => push.listener.onArrive());
  await wait(20);
  expect(push.expired).toBe(4);
});

it('ลงทะเบียนเครื่องเมื่อเปิดสิทธิ์แล้วเท่านั้น ไปเปิดในตั้งค่าของเครื่องแล้วกลับมาก็ลงให้', async () => {
  push.state = 'blocked';
  const app = await openApp();
  await app.go('account');
  await app.call('AccountScreen', 'onNotices');
  const allowed = () => (app.on('NoticeSettingsScreen').push as { state: string }).state;
  expect([push.registered, allowed()]).toEqual([[], 'blocked']);
  push.state = 'on';
  turnApp('background');
  turnApp('active');
  await wait(20);
  expect([push.registered, allowed()]).toEqual([['th'], 'on']);
  // เปลี่ยนภาษาแล้วข้อความที่เด้งเปลี่ยนตาม
  push.lang = 'en';
  await app.go('courses');
  expect(push.registered).toEqual(['th', 'en']);
});

it('หน้าแรกชวนเปิดแจ้งเตือน กำลังลงทะเบียนใบหน้าให้ทำเรื่องนั้นก่อน คนที่ไม่ยินยอมชวนเลย', async () => {
  push.state = 'ask';
  type Card = { type: { displayName: string }; props: { push: { state: string; ask: () => Promise<void> } } };
  const cards = (app: Awaited<ReturnType<typeof openApp>>) => (app.on('TimetableScreen').banner as { props: { children: (false | Card)[] } }).props.children.filter(card => card !== false);
  const names = (app: Awaited<ReturnType<typeof openApp>>) => cards(app).map(({ type }) => type.displayName);
  const app = await openApp();
  expect([names(app), cards(app)[0].props.push.state]).toEqual([['PushCard'], 'ask']);
  await act(() => cards(app)[0].props.push.ask());
  expect([cards(app)[0].props.push.state, push.registered]).toEqual(['on', ['th']]);
  startClock();
  expect(names(await openApp({ face: { complete: false } }))).toEqual(['View']);
  startClock();
  expect(names(await openApp({ face: { complete: false }, consent: null }))).toEqual(['View', 'PushCard']);
});

const page = { home: 'TimetableScreen', courses: 'CoursesScreen', leave: 'LeaveScreen', account: 'AccountScreen' };
it('เปลี่ยนแท็บแล้วหน้าที่ไม่เกี่ยวได้ค่าเดิมทุกตัว จึงไม่ต้องวาดใหม่ ปุ่มในทุกหน้าก็เป็นตัวเดิม', async () => {
  push.state = 'ask';
  const app = await openApp({ face: { complete: false }, consent: null });
  const tabs = Object.entries(page);
  const all = () => Object.fromEntries(tabs.map(([tab, name]) => [tab, { ...app.on(name) }]));
  // เปิดหน้าซ้อนค้างไว้ในแท็บอื่นด้วย
  await app.go('courses');
  await app.call('CoursesScreen', 'onOpen', COURSE);
  await app.go('leave');
  await app.go('home');
  for (const [from, to] of [['home', 'courses'], ['courses', 'leave'], ['leave', 'account'], ['account', 'home']]) {
    const before = all();
    await app.go(to);
    const after = all();
    const changed = tabs.flatMap(([tab]) => Object.keys(after[tab]).filter(key => !Object.is(after[tab][key], before[tab][key])).map(key => `${tab}.${key}`)).sort();
    // หน้าบัญชีไม่มี active ของตัวเอง
    const expected = [from, to].filter(tab => tab !== 'account').map(tab => `${tab}.active`).sort();
    expect([from, to, changed]).toEqual([from, to, expected]);
  }
  // ปุ่มตัวเดิมต้องทำงานกับหน้าล่าสุด ไม่ใช่หน้าตอนเปิดแอป
  const kept = app.on('AccountScreen').onUpload as Go;
  await app.go('account');
  run(() => kept());
  await wait(700);
  expect([app.tab(), app.seen()]).toEqual(['account', 'UploadScreen']);
});

it('กดแท็บแล้วหน้าสลับก่อน แต่ละหน้าค่อยรู้ว่าถูกเปิดทีหลัง จึงไม่ต้องรอหน้าใหม่วาดเสร็จ', async () => {
  const app = await openApp();
  const seen: string[] = [];
  watchDrawn((name, props) => {
    if (name === 'StudentTabBar') seen.push(`เมนู ${props.tab}`);
    if (name === 'CoursesScreen' && props.active) seen.push('รายวิชาเริ่มโหลด');
  });
  await app.go('courses');
  watchDrawn(null);
  expect([seen[0], seen.includes('รายวิชาเริ่มโหลด')]).toEqual(['เมนู courses', true]);
});

it('แท็บที่ถูกหน้าซ้อนบังไว้ เปลี่ยนไปแท็บอื่นแล้วรู้ว่าหน้าไหนวาดทับหน้าไหน', async () => {
  const app = await openApp();
  const change = () => app.scenes().find(({ shown }) => shown)!.change;
  await app.go('leave');
  expect(change()).toEqual({ from: 1, above: true });
  await app.go('courses');
  expect(change()).toEqual({ from: -1, above: false });
  // รายการแจ้งเตือนวาดทีหลังทุกแท็บ
  await app.go('home');
  await app.call('TimetableScreen', 'onOpenNotices');
  await app.call('NoticesScreen', 'onOpen', 'leave');
  expect(change()).toEqual({ from: 1, above: false });
  await app.back();
  expect([app.seen(), change()]).toEqual(['NoticesScreen', { from: -1, above: true }]);
  // ตั้งค่าแจ้งเตือนก็เหมือนกัน
  await app.go('account');
  await app.call('AccountScreen', 'onNotices');
  await app.go('leave');
  expect(change()).toEqual({ from: -1, above: false });
  await app.go('account');
  expect([app.seen(), change()]).toEqual(['NoticeSettingsScreen', { from: 1, above: true }]);
});
