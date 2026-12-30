import { beforeEach, expect, it, vi } from 'vitest';
import { HOLD, PULL_ROOM, TRIGGER } from '../lib/pull-room';
import { mount, now, phone, run, setStill, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => (await import('../testing/phone')).reactNative());
const { usePullRoom } = await import('./pull');
const { useReducedMotion } = await import('./motion');

beforeEach(async () => { startClock(); phone.os = 'android'; await mount(useReducedMotion, undefined); setStill(false); });

async function openList(refreshable = true) {
  const scrollTo = vi.fn();
  const onRefresh = vi.fn();
  const scroll = { current: { scrollTo } } as never;
  const page = await mount(({ refreshing }: { refreshing: boolean }) => usePullRoom(scroll, refreshable ? { refreshing, onRefresh } : undefined), { refreshing: false });
  await wait(50);
  scrollTo.mockClear();
  const moved = (y: number) => run(() => page.out.current.moved(y));
  const end = (y: number) => { moved(y); page.out.current.events.onScrollEndDrag({ nativeEvent: { contentOffset: { y } } } as never); };
  return { get list() { return page.out.current; }, scrollTo, onRefresh, moved, end, refreshing: (refreshing: boolean) => page.update({ refreshing }), unmount: page.unmount };
}
const top = { y: PULL_ROOM, animated: true };
const spinning = { y: PULL_ROOM - HOLD, animated: true };

it('Android เผื่อที่ว่างไว้เหนือหน้าที่รีเฟรชได้ หน้าอื่นและ iPhone ไม่เผื่อ', async () => {
  const android = (await openList()).list;
  expect(android.room).toBe(PULL_ROOM);
  expect(android.props).toEqual({ contentOffset: { x: 0, y: PULL_ROOM }, snapToOffsets: [PULL_ROOM], snapToStart: false, snapToEnd: false });
  // อยู่ที่เดิมคือยังไม่ได้ดึง วงหมุนอยู่กลางที่ว่างเสมอ
  expect(now(android.pulled)).toBe(0);
  expect(now(android.middle!.transform[0].translateY)).toBe(PULL_ROOM / 2);
  android.y.setValue(PULL_ROOM - 40);
  expect(now(android.pulled)).toBe(-40);
  const plain = (await openList(false)).list;
  expect([plain.room, plain.props, plain.middle, now(plain.pulled)]).toEqual([0, undefined, undefined, 0]);
  phone.os = 'ios';
  const ios = (await openList()).list;
  expect([ios.room, ios.props, ios.pulled]).toEqual([0, undefined, ios.y]);
});

it('ดึงถึงระยะแล้วปล่อย รีเฟรชครั้งเดียว หน้าค้างไว้ให้เห็นวงหมุน เสร็จแล้วไหลกลับ', async () => {
  const page = await openList();
  page.list.events.onScrollBeginDrag();
  page.end(PULL_ROOM - TRIGGER);
  expect(page.onRefresh).toHaveBeenCalledTimes(1);
  expect(page.scrollTo).not.toHaveBeenCalled();
  await wait(40);
  expect(page.scrollTo.mock.calls).toEqual([[spinning]]);
  await page.refreshing(true);
  expect(page.scrollTo).toHaveBeenCalledTimes(1);
  // ดึงซ้ำระหว่างโหลดไม่โหลดซ้อน
  page.end(20);
  await wait(40);
  expect(page.onRefresh).toHaveBeenCalledTimes(1);
  expect(page.scrollTo).toHaveBeenLastCalledWith(spinning);
  await page.refreshing(false);
  expect(page.scrollTo).toHaveBeenLastCalledWith(top);
});

it('ดึงไม่ถึงระยะ ไม่รีเฟรชและไหลกลับ เลื่อนดูเนื้อหาปกติหน้าไม่ขยับเอง', async () => {
  const page = await openList();
  page.end(PULL_ROOM - TRIGGER + 1);
  await wait(40);
  expect(page.onRefresh).not.toHaveBeenCalled();
  expect(page.scrollTo.mock.calls).toEqual([[top]]);
  page.end(PULL_ROOM + 300);
  await wait(40);
  page.list.events.onMomentumScrollEnd();
  expect(page.scrollTo).toHaveBeenCalledTimes(1);
});

it('ปัดแรงแล้วหน้าไหลมาหยุดในที่ว่าง ไหลกลับเมื่อหยุด', async () => {
  const page = await openList();
  page.moved(PULL_ROOM - 30);
  page.list.events.onMomentumScrollEnd();
  // แจ้งว่าหยุดแล้วแต่หน้ายังขยับอยู่ รอต่อ
  await wait(60);
  page.moved(PULL_ROOM - 40);
  await wait(60);
  expect(page.scrollTo).not.toHaveBeenCalled();
  await wait(100);
  expect(page.scrollTo.mock.calls).toEqual([[top]]);
  await page.refreshing(true);
  page.list.events.onMomentumScrollEnd();
  await wait(100);
  expect(page.scrollTo).toHaveBeenLastCalledWith(spinning);
});

// Android ไหลราว 250 ms และแจ้งว่าหยุดทั้งตอนถึงที่ กับตอนถูกคำสั่งใหม่ตัด
function likeAndroid(page: Awaited<ReturnType<typeof openList>>) {
  let at = PULL_ROOM;
  let frame: ReturnType<typeof setInterval> | undefined;
  const stopped = () => { setTimeout(() => page.list.events.onMomentumScrollEnd(), 1); };
  page.scrollTo.mockImplementation(({ y: to }: { y: number }) => {
    if (frame) { clearInterval(frame); stopped(); }
    const from = at;
    let step = 0;
    frame = setInterval(() => {
      at = from + (to - from) * ++step / 16;
      page.list.moved(at);
      if (step === 16) { clearInterval(frame); frame = undefined; stopped(); }
    }, 16);
  });
  return { pull: (y: number) => { at = y; page.end(y); }, get at() { return at; } };
}

it.each([100, 250, 300, 310, 1000])('โหลดเสร็จใน %i ms หน้าไหลกลับจนสุด ไม่ตัดการไหลของตัวเองวนไป', async ms => {
  const page = await openList();
  const screen = likeAndroid(page);
  screen.pull(20);
  await page.refreshing(true);
  await wait(ms);
  await page.refreshing(false);
  await wait(900);
  expect(screen.at).toBe(PULL_ROOM);
  expect(page.scrollTo.mock.calls).toEqual([[spinning], [top]]);
});

it('นิ้วยังแตะอยู่ หน้าไม่ไหลหนีนิ้ว แม้โหลดเสร็จพอดี', async () => {
  const page = await openList();
  page.end(20);
  // แตะใหม่ก่อนหน้าเริ่มไหล
  page.list.events.onScrollBeginDrag();
  await wait(40);
  await page.refreshing(true);
  await page.refreshing(false);
  page.list.place();
  await wait(40);
  expect(page.scrollTo).not.toHaveBeenCalled();
});

it('วงหมุนขึ้นเฉพาะตอนที่ว่างเปิดอยู่', async () => {
  const page = await openList();
  const opened = [PULL_ROOM, PULL_ROOM - 1, PULL_ROOM - 2, PULL_ROOM + 50].map(y => { page.moved(y); return page.list.opened; });
  expect(opened).toEqual([false, false, true, false]);
  const plain = await openList(false);
  plain.moved(-50);
  expect(plain.list.opened).toBe(false);
});

it('จอโตขึ้นตอนเปิดแอป เลื่อนกลับใต้ที่ว่างหลังวาดเสร็จโดยไม่ขยับให้เห็น', async () => {
  const page = await openList();
  page.moved(0);
  page.list.place();
  page.list.place();
  await wait(17);
  expect(page.scrollTo).not.toHaveBeenCalled();
  await wait(17);
  expect(page.scrollTo.mock.calls).toEqual([[{ y: PULL_ROOM, animated: false }]]);
  page.moved(PULL_ROOM);
  page.list.place();
  await wait(40);
  page.moved(0);
  await page.refreshing(true);
  page.list.place();
  await wait(40);
  expect(page.scrollTo).toHaveBeenCalledTimes(1);
});

it('ปิดหน้าไปแล้วไม่เลื่อนตามหลัง', async () => {
  const page = await openList();
  page.end(20);
  page.list.place();
  await page.unmount();
  await wait(100);
  expect(page.scrollTo).not.toHaveBeenCalled();
});

it('ลดการเคลื่อนไหวไว้ หน้ากลับทันทีไม่ไหล', async () => {
  setStill(true);
  const page = await openList();
  page.end(PULL_ROOM - 10);
  await wait(40);
  expect(page.scrollTo.mock.calls).toEqual([[{ ...top, animated: false }]]);
});
