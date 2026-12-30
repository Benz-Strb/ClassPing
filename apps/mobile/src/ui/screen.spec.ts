import { beforeEach, expect, it, vi } from 'vitest';
import { mount, phone, reactNative, startClock } from '../testing/phone';

const device = vi.hoisted(() => ({ parts: {}, frame: { x: 0, y: 0, width: 400, height: 860 } }));
vi.mock('react-native', () => device.parts);
device.parts = await reactNative();
// จอจริงสูง 800 หน้าต่างที่ Android บอกไม่รวมแถบเวลากับแถบล่าง
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaFrame: () => device.frame, useSafeAreaInsets: () => phone.insets }));

// ไฟล์นี้เลือกวิธีตามเครื่องตอนโหลด
const load = (os: typeof phone.os) => { phone.os = os; vi.resetModules(); return import('./screen'); };
const insets = (bottom: number) => ({ top: 24, right: 0, bottom, left: 0 });
beforeEach(() => { startClock(); phone.insets = insets(30); phone.width = 400; phone.height = 800; });

it('Android ใช้ความสูงทั้งจอ เครื่องอื่นใช้ขนาดหน้าต่าง', async () => {
  const height = async (os: typeof phone.os) => (await mount((await load(os)).useScreenSize, undefined)).out.current.height;
  expect([await height('android'), await height('ios')]).toEqual([860, 800]);
});

// หน้าเข้าสู่ระบบวาดห้องตามขนาดจอ ได้ 0 แล้ววาดไม่ได้ แอปปิดตัวเอง
it.each([[0, 0], [0, 860], [400, 0]])('Android เพิ่งเปิดแอปยังไม่รู้ขนาดจอ (%i × %i) ใช้ขนาดหน้าต่างไปก่อน', async (width, height) => {
  const real = device.frame;
  device.frame = { x: 0, y: 0, width, height };
  const page = await mount((await load('android')).useScreenSize, undefined);
  expect(page.out.current).toMatchObject({ width: 400, height: 800 });
  device.frame = real;
  await page.update(undefined);
  expect(page.out.current).toMatchObject({ width: 400, height: 860 });
});

it('Android แป้นพิมพ์เปิดแล้วเมนูล่างไม่ลอยขึ้นไปอยู่เหนือแป้น', async () => {
  const { useInsets } = await load('android');
  const page = await mount(useInsets, undefined);
  expect(page.out.current).toEqual(insets(30));
  phone.insets = insets(330);
  await page.update(undefined);
  expect(page.out.current).toEqual(insets(30));
  // ซ่อนแถบล่างของเครื่อง ขอบเล็กลงจริง
  phone.insets = insets(0);
  await page.update(undefined);
  expect(page.out.current.bottom).toBe(0);
  phone.insets = insets(30);
  await page.update(undefined);
  expect(page.out.current.bottom).toBe(0);
});

it.each([['width', 700], ['height', 500]] as const)('ขนาดหน้าต่างเปลี่ยน (%s) เริ่มนับขอบใหม่', async (side, size) => {
  const { useInsets } = await load('android');
  const page = await mount(useInsets, undefined);
  phone[side] = size;
  phone.insets = insets(48);
  await page.update(undefined);
  expect(page.out.current.bottom).toBe(48);
  phone.insets = insets(300);
  await page.update(undefined);
  expect(page.out.current.bottom).toBe(48);
});

it('iPhone ใช้ขอบจอตามที่เครื่องบอก', async () => {
  const { useInsets } = await load('ios');
  const page = await mount(useInsets, undefined);
  phone.insets = insets(330);
  await page.update(undefined);
  expect(page.out.current.bottom).toBe(330);
});

const box = (...at: number[]) => ({ measureInWindow: (done: (...at: number[]) => void) => done(...at) }) as never;
it('ตำแหน่งบนจอของ Android นับจากมุมจอจริง ไม่ใช่ใต้แถบเวลา', async () => {
  const measured = async (os: typeof phone.os, root: boolean) => {
    const { measureOnScreen, setRoot } = await load(os);
    if (root) setRoot(box(-2, -24, 400, 860));
    const done = vi.fn();
    measureOnScreen(box(10, 100, 300, 50), done);
    return done.mock.calls;
  };
  expect(await measured('android', true)).toEqual([[12, 124, 300, 50]]);
  expect(await measured('android', false)).toEqual([[10, 100, 300, 50]]);
  expect(await measured('ios', true)).toEqual([[10, 100, 300, 50]]);
});
