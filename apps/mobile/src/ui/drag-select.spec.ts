import { beforeEach, expect, it, vi } from 'vitest';
import { finger, mount, now, run, setStill, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => (await import('../testing/phone')).reactNative());
const { useDragSelect } = await import('./drag-select');

beforeEach(() => { startClock(); setStill(false); });

// แถบ 3 ช่อง ช่องละ 100 เริ่มที่ 20 จากขอบจอ ช่องแรกเริ่มที่ 24
async function openBar({ index = 0, enabled = true, width = 308 } = {}) {
  const onPick = vi.fn();
  const base = { count: 3, index, pad: 4, enabled, onPick };
  const bar = await mount(useDragSelect, base);
  const ref = bar.out.current.track.ref as { current: unknown };
  ref.current = { measureInWindow: (done: (x: number) => void) => done(20) };
  if (width) run(() => bar.out.current.track.onLayout({ nativeEvent: { layout: { width } } } as never));
  await wait(16);
  return {
    get bar() { return bar.out.current; }, onPick,
    touch: (x: number) => finger(bar.out.current.track as never, x),
    x: () => now(bar.out.current.pill!.transform[0].translateX),
    scale: () => now((bar.out.current.pill!.transform[1] as { scale: unknown }).scale),
    update: (next: Partial<typeof base>) => bar.update({ ...base, ...next }), unmount: bar.unmount,
  };
}

it('ลากแถบไปช่องไหน ตัวหนังสือเปลี่ยนตามทันที ปล่อยแล้วเลือกช่องนั้นครั้งเดียว', async () => {
  const page = await openBar();
  expect([page.bar.pill!.width, page.x(), page.bar.shown]).toEqual([100, 0, 0]);
  const touch = page.touch(74).move(110);
  expect(page.bar.shown).toBe(1);
  expect(page.scale()).toBeGreaterThan(1);
  touch.move(200);
  expect(page.bar.shown).toBe(2);
  expect(page.onPick).not.toHaveBeenCalled();
  touch.release();
  expect(page.onPick.mock.calls).toEqual([[2]]);
  await page.update({ index: 2 });
  await wait(500);
  expect([page.x(), page.scale(), page.bar.shown]).toEqual([200, 1, 2]);
  expect(page.onPick).toHaveBeenCalledTimes(1);
});

it('แถบอยู่กลางนิ้วแต่ไม่หลุดขอบ และไม่กระโดดตอนเริ่มจับจากช่องอื่น', async () => {
  const page = await openBar();
  // จับที่ช่องสุดท้ายทั้งที่แถบอยู่ช่องแรก
  const touch = page.touch(300).move(-9, 0, 16);
  expect(touch.owns).toBe(true);
  expect(page.x()).toBeCloseTo(0);
  await wait(300);
  expect(page.x()).toBeCloseTo(200);
  touch.move(-126);
  // นิ้วอยู่ที่ 174 ห่างจากต้นช่องแรก 150 แถบกว้าง 100 จึงเริ่มที่ 100
  expect(page.x()).toBeCloseTo(100);
  touch.move(900);
  expect(page.x()).toBeCloseTo(200);
  touch.move(-900);
  expect(page.x()).toBeCloseTo(0);
});

it('ปล่อยที่ช่องเดิม หรือเครื่องยึดการลากไป ไม่นับว่าเลือก', async () => {
  const page = await openBar({ index: 1 });
  page.touch(174).move(30).release();
  await wait(500);
  expect([page.x(), page.bar.shown]).toEqual([100, 1]);
  const touch = page.touch(174).move(100);
  expect(page.bar.shown).toBe(2);
  expect(touch.lets('onResponderTerminationRequest')).toBe(false);
  touch.steal();
  await wait(500);
  expect([page.x(), page.bar.shown]).toEqual([100, 1]);
  expect(page.onPick).not.toHaveBeenCalled();
});

it('เลือกแล้วค่าไม่เปลี่ยน แถบกลับช่องเดิมเอง', async () => {
  const page = await openBar();
  page.touch(74).move(200).release();
  await wait(900);
  expect([page.x(), page.bar.shown]).toEqual([200, 2]);
  await wait(600);
  expect([page.x(), page.bar.shown]).toEqual([0, 0]);
});

it('จับใหม่ระหว่างรอค่า แถบไม่ถูกดึงกลับจากใต้นิ้ว', async () => {
  const page = await openBar();
  page.touch(74).move(200).release();
  await wait(700);
  const again = page.touch(274).move(-90);
  await wait(600);
  expect(page.bar.shown).toBe(1);
  // ค่าเปลี่ยนจากที่อื่นระหว่างลากก็ไม่ดึง
  await page.update({ index: 2 });
  await wait(400);
  expect(page.bar.shown).toBe(1);
  again.release();
  expect(page.onPick).toHaveBeenLastCalledWith(1);
});

it('แตะปกติเลือกได้ แต่การกดที่เบราว์เซอร์แถมมาหลังลากไม่นับ', async () => {
  const page = await openBar();
  page.bar.press(1);
  expect(page.onPick.mock.calls).toEqual([[1]]);
  page.touch(74).move(200).release();
  page.bar.press(0);
  await wait(59);
  page.bar.press(0);
  expect(page.onPick.mock.calls).toEqual([[1], [2]]);
  await wait(1);
  page.bar.press(0);
  expect(page.onPick).toHaveBeenLastCalledWith(0);
});

it('ค่าเปลี่ยนจากที่อื่น แถบไหลไปช่องนั้น', async () => {
  const page = await openBar();
  await page.update({ index: 2 });
  expect(page.x()).toBeLessThan(200);
  await wait(400);
  expect([page.x(), page.bar.shown]).toEqual([200, 2]);
});

it('ปิดไว้ ยังไม่รู้ความกว้าง หรือเลื่อนขึ้นลง ไม่รับการลาก', async () => {
  expect((await openBar({ enabled: false })).touch(74).move(110).owns).toBe(false);
  const blank = await openBar({ width: 0 });
  expect([blank.bar.pill, blank.touch(74).move(110).owns]).toEqual([null, false]);
  // แคบกว่าขอบสองข้างก็ยังไม่มีแถบ
  expect((await openBar({ width: 6 })).bar.pill).toBe(null);
  expect((await openBar()).touch(74).move(10, 90).owns).toBe(false);
});

it('ลดการเคลื่อนไหวไว้ แถบไปช่องใหม่ทันทีและไม่ขยาย', async () => {
  setStill(true);
  const page = await openBar();
  const touch = page.touch(300).move(-9, 0, 16);
  expect([page.x(), page.scale()]).toEqual([200, 1]);
  touch.move(-126).release();
  expect(page.x()).toBe(100);
  await wait(1000);
  expect([page.x(), page.bar.shown]).toEqual([0, 0]);
  await page.update({ index: 2 });
  expect([page.x(), page.bar.shown]).toEqual([200, 2]);
});

it('ปิดหน้าไปแล้วไม่ดึงแถบกลับตามหลัง', async () => {
  const page = await openBar();
  page.touch(74).move(200).release();
  await page.unmount();
  const errors = vi.spyOn(console, 'error');
  await wait(2000);
  expect(errors).not.toHaveBeenCalled();
});

it('จับซ้ำตอนแถบยังตามนิ้วไม่ทัน แถบไปต่อจากที่เห็นอยู่ ไม่กระโดด', async () => {
  const page = await openBar();
  page.touch(300).move(-9, 0, 16).release();
  await wait(60);
  const seen = page.x();
  expect(seen).toBeGreaterThan(20);
  expect(seen).toBeLessThan(180);
  const again = page.touch(300).move(-9, 0, 16);
  expect(again.owns).toBe(true);
  expect(Math.abs(page.x() - seen)).toBeLessThan(40);
  expect(page.scale()).toBeLessThan(1.1);
});

it('ลดการเคลื่อนไหวไว้ ลากอยู่แถบก็ไม่ขยาย', async () => {
  setStill(true);
  const page = await openBar();
  const touch = page.touch(74).move(110);
  await wait(300);
  expect([touch.owns, page.scale()]).toEqual([true, 1]);
});
