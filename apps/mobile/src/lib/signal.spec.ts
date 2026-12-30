import { beforeEach, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ state: 'active', listeners: new Set<(state: string) => void>() }));
vi.mock('react-native', () => ({ AppState: {
  get currentState() { return phone.state; },
  addEventListener: (_name: string, listener: (state: string) => void) => { phone.listeners.add(listener); return { remove: () => phone.listeners.delete(listener) }; },
} }));
// ช่องเดิมที่ยังออกไม่เสร็จ ขอใหม่ได้ตัวเดิมที่ใช้ต่อไม่ได้ เหมือนของจริง
const line = vi.hoisted(() => ({ log: [] as string[], open: null as null | { status: (now: string) => void; hear: () => void }, leaving: null as null | (() => void) }));
vi.mock('./supabase', () => ({ supabase: {
  channel: (topic: string) => {
    line.log.push(line.leaving ? `ใช้ไม่ได้ ${topic}` : `เปิด ${topic}`);
    const made = { status: (_now: string) => {}, hear: () => {} };
    const channel = {
      on: (_type: string, { event }: { event: string }, hear: () => void) => { if (event === 'new') made.hear = hear; return channel; },
      subscribe: (status: (now: string) => void) => { made.status = status; line.open = made; return channel; },
    };
    return channel;
  },
  removeChannel: () => { line.log.push('ปิด'); line.open = null; return new Promise<void>(done => { line.leaving = () => { line.leaving = null; done(); }; }); },
} }));
const { watchNews } = await import('./signal');

const turn = (state: string) => { phone.state = state; phone.listeners.forEach(listener => listener(state)); };
const settle = () => new Promise(done => setTimeout(done, 0));
let stop = () => {};

beforeEach(async () => {
  stop();
  await settle();
  line.leaving?.();
  await settle();
  line.log.length = 0;
  phone.state = 'active';
});

it('ฟังช่องของตัวเอง ได้สัญญาณแล้วบอกทุกครั้ง', async () => {
  const onNews = vi.fn();
  stop = watchNews('u1', onNews);
  await settle();
  line.open!.status('SUBSCRIBED');
  expect([line.log, onNews.mock.calls.length]).toEqual([['เปิด notices-u1'], 0]);
  line.open!.hear();
  line.open!.hear();
  expect(onNews).toHaveBeenCalledTimes(2);
});

it('สายหลุดแล้วต่อกลับมาได้ บอกหนึ่งครั้ง เพราะช่วงที่หลุดอาจมีเรื่องใหม่', async () => {
  const onNews = vi.fn();
  stop = watchNews('u1', onNews);
  await settle();
  for (const now of ['SUBSCRIBED', 'CHANNEL_ERROR', 'TIMED_OUT']) line.open!.status(now);
  expect(onNews).not.toHaveBeenCalled();
  line.open!.status('SUBSCRIBED');
  expect(onNews).toHaveBeenCalledTimes(1);
});

it('พับแอปแล้วเลิกต่อสาย ปัดศูนย์แจ้งเตือนลงมายังต่ออยู่ เปิดกลับมาเร็วก็รอช่องเดิมปิดก่อน', async () => {
  stop = watchNews('u1', vi.fn());
  await settle();
  turn('inactive');
  turn('active');
  await settle();
  expect(line.log).toEqual(['เปิด notices-u1']);
  turn('background');
  turn('background');
  await settle();
  turn('active');
  await settle();
  expect(line.log).toEqual(['เปิด notices-u1', 'ปิด']);
  line.leaving!();
  await settle();
  expect(line.log).toEqual(['เปิด notices-u1', 'ปิด', 'เปิด notices-u1']);
});

it('พับแอปกลับไปอีกก่อนช่องเดิมปิดเสร็จ ไม่เปิดช่องค้างไว้', async () => {
  stop = watchNews('u1', vi.fn());
  await settle();
  turn('background');
  await settle();
  turn('active');
  turn('background');
  line.leaving!();
  await settle();
  expect(line.log).toEqual(['เปิด notices-u1', 'ปิด']);
});

it('ออกจากระบบแล้วเลิกฟัง สัญญาณที่มาทีหลังไม่บอก คนใหม่ได้ช่องของตัวเอง', async () => {
  const [first, second] = [vi.fn(), vi.fn()];
  const leave = watchNews('u1', first);
  await settle();
  const old = line.open!;
  leave();
  stop = watchNews('u2', second);
  old.hear();
  await settle();
  line.leaving!();
  await settle();
  turn('background');
  await settle();
  expect(line.log).toEqual(['เปิด notices-u1', 'ปิด', 'เปิด notices-u2', 'ปิด']);
  expect(first).not.toHaveBeenCalled();
});

it('เริ่มตอนแอปพับอยู่ รอเปิดแอปค่อยต่อสาย', async () => {
  phone.state = 'background';
  stop = watchNews('u1', vi.fn());
  await settle();
  expect(line.log).toEqual([]);
  turn('active');
  await settle();
  expect(line.log).toEqual(['เปิด notices-u1']);
});
