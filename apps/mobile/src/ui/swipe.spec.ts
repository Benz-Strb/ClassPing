import { beforeEach, expect, it, vi } from 'vitest';
import { give } from '../lib/tab-drag';
import { finger, mount, now, setStill, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => (await import('../testing/phone')).reactNative());
const { useBackSwipe, useCover, useTabSwipe, useTurn } = await import('./swipe');

beforeEach(() => { startClock(); setStill(false); });

async function openPage(props: Partial<Parameters<typeof useBackSwipe>[0]> = {}) {
  const calls: string[] = [];
  const base = { enabled: true, width: 400, page: 'วิชา', onStart: () => calls.push('เริ่ม'), onBack: () => calls.push('กลับ'), ...props };
  const page = await mount(useBackSwipe, base);
  await wait(16);
  return { calls, swipe: page.out.current, touch: (x = 100) => finger(page.out.current.handlers as never, x), x: () => now(page.out.current.scene.drag), covered: () => now(page.out.current.scene.covered), update: (next: Partial<typeof base>) => page.update({ ...base, ...next }), unmount: page.unmount };
}

it('ปัดขวาเกินครึ่งจอ หน้าตามนิ้ว แล้วกลับเมื่อหน้าไหลพ้นจอ', async () => {
  const page = await openPage();
  const touch = page.touch().move(150);
  // ก้าวแรกใช้ตัดสินว่าเป็นการปัดไหม ระยะเริ่มนับหลังจากนั้น
  expect(page.x()).toBe(135);
  touch.move(260).release();
  expect(page.calls).toEqual(['เริ่ม']);
  await wait(1000);
  expect(page.calls).toEqual(['เริ่ม', 'กลับ']);
  expect(page.x()).toBe(400);
  // หน้าที่รูดออกไปต้องหายก่อนค่อยคืนตำแหน่ง ไม่งั้นจะกระพริบกลับมา
  await page.update({ enabled: false, page: 'รายวิชา' });
  expect(page.x()).toBe(400);
  await wait(40);
  expect(page.x()).toBe(0);
  expect(page.covered()).toBe(0);
});

it('ลากไม่ถึงครึ่งแล้วปล่อย หน้าไหลกลับที่เดิม ลากไปทางซ้ายหน้าไม่ขยับ', async () => {
  const page = await openPage();
  page.touch().move(60, 0, 600).release();
  await wait(1000);
  expect(page.x()).toBe(0);
  page.touch().move(40).move(-90).release();
  expect(page.x()).toBe(0);
  await wait(1000);
  expect(page.calls).toEqual(['เริ่ม', 'เริ่ม']);
});

it('สะบัดสั้นๆ ก็กลับ แต่หยุดนิ้วค้างไว้ก่อนปล่อยไม่นับความเร็ว', async () => {
  const flick = await openPage();
  flick.touch().move(80, 0, 64).release();
  await wait(1000);
  expect(flick.calls).toEqual(['เริ่ม', 'กลับ']);
  const held = await openPage();
  held.touch().move(80, 0, 64).hold(150).release();
  await wait(1000);
  expect(held.calls).toEqual(['เริ่ม']);
});

it('เลื่อนขึ้นลง หน้าที่กลับไม่ได้ และตอนมีแผ่นเปิดทับ ไม่รับการปัด', async () => {
  const page = await openPage();
  expect(page.touch().move(30, 120).owns).toBe(false);
  expect(page.touch(300).move(-120).owns).toBe(false);
  const sheet = await mount(useCover, true as boolean);
  expect(page.touch().move(150).owns).toBe(false);
  await sheet.update(false);
  const touch = page.touch().move(150);
  expect(touch.owns).toBe(true);
  // กำลังลากอยู่ ใครขอไปก็ไม่ให้
  expect(touch.lets('onResponderTerminationRequest')).toBe(false);
  touch.steal();
  await wait(1000);
  expect([page.x(), page.calls]).toEqual([0, ['เริ่ม']]);
  await page.update({ enabled: false });
  expect(page.touch().move(150).owns).toBe(false);
});

it('ปัดซ้ำก่อนหน้าไหลจบ ไปให้ถึงก่อน การปัดซ้ำไม่ย้อนเพิ่มอีกหน้า', async () => {
  const page = await openPage();
  page.touch().move(260).release();
  expect(page.calls).toEqual(['เริ่ม']);
  // ลากทีละก้าวหลังหน้าถึงแล้วไม่ใช่เรื่องนี้ ดูแค่ก้าวแรกที่นับเป็นการปัด
  expect(page.touch().move(20, 0, 16).owns).toBe(false);
  expect(page.calls).toEqual(['เริ่ม', 'กลับ']);
  await wait(1000);
  expect(page.calls).toEqual(['เริ่ม', 'กลับ']);
});

it('เปิดหน้าซ้อน เริ่มจากนอกจอขวาแล้วเลื่อนเข้า ระหว่างนั้นยังปัดกลับไม่ได้', async () => {
  const page = await openPage({ enabled: false });
  page.swipe.enter();
  expect([page.x(), page.covered()]).toEqual([400, 1]);
  await page.update({ enabled: true, page: 'รอวิชา' });
  await wait(60);
  const half = page.x();
  expect(half).toBeGreaterThan(0);
  expect(half).toBeLessThan(400);
  expect(page.touch().move(20, 0, 16).owns).toBe(false);
  // ได้ชื่อวิชาจริงระหว่างทาง หน้าต้องไม่กระโดด
  const before = page.x();
  await page.update({ enabled: true, page: 'วิชาจริง' });
  expect(Math.abs(page.x() - before)).toBeLessThan(60);
  expect(page.x()).toBeGreaterThan(0);
  await wait(1000);
  expect([page.x(), page.covered()]).toEqual([0, 1]);
  expect(page.touch().move(150).owns).toBe(true);
});

it('กดปุ่มย้อนกลับ หน้าเลื่อนออกเอง กดซ้ำไม่ย้อนสองครั้ง', async () => {
  const page = await openPage();
  page.swipe.leave();
  page.swipe.leave();
  expect(page.calls).toEqual(['เริ่ม']);
  await wait(1000);
  expect(page.calls).toEqual(['เริ่ม', 'กลับ']);
});

it('เปลี่ยนหน้าโดยไม่ได้ปัด ตำแหน่งกลับเป็น 0 ทันที', async () => {
  const page = await openPage();
  page.touch().move(90);
  await page.update({ page: 'อีกวิชา' });
  expect([page.x(), page.covered()]).toEqual([0, 1]);
});

it('ลดการเคลื่อนไหวไว้ เปิดและกลับทันทีไม่เลื่อน', async () => {
  setStill(true);
  const page = await openPage({ enabled: false });
  page.swipe.enter();
  expect([page.x(), page.covered()]).toEqual([0, 0]);
  await page.update({ enabled: true });
  page.swipe.leave();
  expect(page.calls).toEqual(['เริ่ม', 'กลับ']);
});

async function openMonth(can: (by: -1 | 1) => boolean = () => true) {
  const turned: number[] = [];
  const month = await mount(useTurn, { can, onTurn: (by: -1 | 1) => { turned.push(by); } });
  await wait(16);
  return { turned, touch: (x = 200) => finger(month.out.current.handlers as never, x), x: () => now(month.out.current.x) };
}

it('ปัดซ้ายไปเดือนหน้า ปัดขวาไปเดือนก่อน เนื้อหาขยับตามนิ้วแบบฝืน', async () => {
  const month = await openMonth();
  const touch = month.touch().move(-90);
  expect(month.x()).toBeCloseTo(give(-90, 90));
  touch.release();
  expect(month.turned).toEqual([1]);
  // เดือนใหม่เข้ามาจากฝั่งที่ปัดไปหา แล้วหยุดที่เดิม
  expect(month.x()).toBeCloseTo(28);
  await wait(400);
  expect(month.x()).toBe(0);
  month.touch().move(90).release();
  expect(month.turned).toEqual([1, -1]);
  expect(month.x()).toBeCloseTo(-28);
});

it('แตะเฉยๆ เลื่อนขึ้นลง หรือปัดจากขอบจอ ไม่เปลี่ยนเดือน', async () => {
  const month = await openMonth();
  const tap = month.touch();
  // รับไว้ตั้งแต่แตะ แต่ยังไม่ห้ามการเลื่อนของเครื่อง และยอมให้คนอื่นรับต่อ
  expect([tap.owns, tap.blocks, tap.lets('onResponderTerminationRequest')]).toEqual([true, false, true]);
  tap.release();
  month.touch().move(20, 120).release();
  month.touch(10).move(120).release();
  month.touch(390).move(-120).release();
  expect([month.turned, month.x()]).toEqual([[], 0]);
  const swiping = month.touch().move(-90);
  expect(swiping.lets('onResponderTerminationRequest')).toBe(false);
});

it('ปัดนิดเดียว สุดเดือนที่ดูได้ หรือเครื่องยึดการลากไป เดือนไม่เปลี่ยน', async () => {
  const month = await openMonth(by => by === -1);
  month.touch().move(-120).release();
  expect([month.turned, month.x()]).toEqual([[], 0]);
  month.touch().move(30, 0, 600).release();
  await wait(400);
  const touch = month.touch().move(120);
  expect(month.x()).toBeGreaterThan(0);
  touch.steal();
  await wait(400);
  expect([month.turned, month.x()]).toEqual([[], 0]);
});

it('ลดการเคลื่อนไหวไว้ เปลี่ยนเดือนแล้วอยู่กับที่ทันที', async () => {
  setStill(true);
  const month = await openMonth();
  month.touch().move(-90).release();
  expect([month.turned, month.x()]).toEqual([[1], 0]);
});

async function openTab(sides: number[] = [-1, 1]) {
  const calls: string[] = [];
  const arrived = { current: false };
  const say = (name: string) => (by?: -1 | 1) => { calls.push(by ? `${name} ${by}` : name); };
  const base = { enabled: true, width: 400, page: 'หน้าหลัก' as unknown, beside: (by: -1 | 1) => sides.includes(by), arrived, onStart: say('เริ่ม'), onSettle: say('กำลังไป'), onEnd: say('อยู่ที่เดิม'), onArrive: say('ถึง') };
  const tab = await mount(useTabSwipe, base);
  await wait(16);
  return { calls, arrived, touch: (x = 200) => finger(tab.out.current.handlers as never, x), x: () => now(tab.out.current.pan), update: (next: Partial<typeof base>) => tab.update({ ...base, ...next }) };
}

it('ปัดซ้ายไปแท็บถัดไป หน้าตามนิ้วจนสุดความกว้างจอ', async () => {
  const tab = await openTab();
  const touch = tab.touch(380).move(-120);
  expect(tab.x()).toBeLessThan(-100);
  touch.move(-900);
  expect(tab.x()).toBe(-400);
  // ดึงย้อนแล้วหยุดค้าง ไม่ใช่สะบัดกลับ จึงยังไปต่อ
  touch.move(-260).hold(150).release();
  expect(tab.calls).toEqual(['เริ่ม 1', 'กำลังไป 1']);
  expect(tab.arrived.current).toBe(false);
  await wait(1000);
  expect(tab.calls).toEqual(['เริ่ม 1', 'กำลังไป 1', 'ถึง 1']);
  expect([tab.arrived.current, tab.x()]).toEqual([true, -400]);
  await tab.update({ page: 'ตาราง' });
  expect(tab.x()).toBe(0);
});

it('ปัดขวาไปแท็บก่อนหน้า ปล่อยก่อนถึงครึ่งแล้วอยู่ที่เดิม', async () => {
  const tab = await openTab();
  tab.touch(50).move(260).release();
  await wait(1000);
  expect(tab.calls).toEqual(['เริ่ม -1', 'กำลังไป -1', 'ถึง -1']);
  expect(tab.x()).toBe(400);
  const short = await openTab();
  short.touch().move(-60, 0, 600).release();
  await wait(1000);
  expect([short.calls, short.x()]).toEqual([['เริ่ม 1', 'อยู่ที่เดิม'], 0]);
});

it('สุดแท็บแล้วหน้าอยู่นิ่งแต่ยังรับการปัดไว้ ลากย้อนในการแตะเดิมไปอีกฝั่งได้', async () => {
  const tab = await openTab([-1]);
  const touch = tab.touch().move(-80);
  expect([touch.owns, tab.x(), tab.calls]).toEqual([true, 0, []]);
  touch.move(-75).release();
  await wait(1000);
  expect(tab.calls).toEqual([]);
  const back = tab.touch().move(-80).move(60);
  expect(tab.calls).toEqual(['เริ่ม -1']);
  expect(tab.x()).toBeGreaterThan(20);
  // เริ่มขยับแล้วไปได้ทางเดียว
  back.move(-100);
  expect(tab.x()).toBe(0);
  expect(tab.calls).toEqual(['เริ่ม -1']);
});

it('ปิดไว้ มีแผ่นเปิดทับ หรือเลื่อนขึ้นลง ไม่รับการปัดเปลี่ยนแท็บ', async () => {
  const tab = await openTab();
  expect(tab.touch().move(-20, 120).owns).toBe(false);
  const sheet = await mount(useCover, true as boolean);
  expect(tab.touch().move(-120).owns).toBe(false);
  await sheet.unmount();
  const touch = tab.touch().move(-120);
  expect([touch.owns, touch.lets('onResponderTerminationRequest')]).toEqual([true, false]);
  touch.steal();
  await wait(1000);
  expect([tab.calls, tab.x()]).toEqual([['เริ่ม 1', 'อยู่ที่เดิม'], 0]);
  await tab.update({ enabled: false });
  expect(tab.touch().move(-120).owns).toBe(false);
});

it('ปัดซ้ำระหว่างหน้าไหล ไปถึงแท็บนั้นก่อน', async () => {
  const tab = await openTab();
  tab.touch(380).move(-260).release();
  expect(tab.touch().move(-20, 0, 16).owns).toBe(false);
  expect(tab.calls).toEqual(['เริ่ม 1', 'กำลังไป 1', 'ถึง 1']);
  await wait(1000);
  expect(tab.calls).toHaveLength(3);
});

it('สะบัดสั้นๆ เปลี่ยนเดือนและเปลี่ยนแท็บได้ หยุดนิ้วก่อนปล่อยไม่นับ', async () => {
  const month = await openMonth();
  month.touch().move(-45, 0, 32).hold(200).release();
  expect(month.turned).toEqual([]);
  await wait(400);
  month.touch().move(-45, 0, 32).release();
  expect(month.turned).toEqual([1]);
  const tab = await openTab();
  tab.touch().move(-60, 0, 32).hold(200).release();
  await wait(1000);
  expect(tab.calls).toEqual(['เริ่ม 1', 'อยู่ที่เดิม']);
  tab.touch().move(-60, 0, 32).release();
  await wait(1000);
  expect(tab.calls.slice(2)).toEqual(['เริ่ม 1', 'กำลังไป 1', 'ถึง 1']);
});

it('ลากย้อนจากฝั่งที่สุดแล้ว นับระยะจากจุดที่หน้าเริ่มขยับ', async () => {
  const tab = await openTab([-1]);
  // หน้าเริ่มขยับหลังนิ้วย้อนผ่านจุดที่แตะไปเล็กน้อย จึงขยับน้อยกว่าที่นิ้วไป
  const touch = tab.touch(150).move(-60).move(195);
  expect(tab.x()).toBeGreaterThan(165);
  expect(tab.x()).toBeLessThan(200);
  touch.hold(200).release();
  await wait(1000);
  expect(tab.calls).toEqual(['เริ่ม -1', 'อยู่ที่เดิม']);
});

it('เปิดหน้าซ้อนแบบไม่เลื่อน หน้าอยู่กับที่และนับว่ามีหน้าซ้อน', async () => {
  const page = await openPage({ enabled: false });
  page.swipe.enter();
  await page.update({ enabled: true });
  await wait(1000);
  await page.update({ enabled: false });
  await page.update({ enabled: true });
  expect([page.x(), page.covered()]).toEqual([0, 1]);
});

it('หน้าข้างในรับการปัดเองอยู่ หน้านอกไม่แย่ง กลับมาที่หน้านอกแล้วปัดได้', async () => {
  let inside = true;
  const page = await openPage({ held: () => inside });
  expect(page.touch().move(150).owns).toBe(false);
  inside = false;
  expect(page.touch().move(150).owns).toBe(true);
});
