import { inTurn } from './in-turn.js';

const MAX_WAIT_MS = 15_000;

describe('inTurn', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('ทำทีละงานตามลำดับ งานที่พังไม่กั้นงานถัดไป', async () => {
    const run = inTurn();
    const log: string[] = [];
    const job = (name: string, ms: number, fail = false) => async () => {
      log.push(`เริ่ม ${name}`);
      await new Promise((resolve) => setTimeout(resolve, ms));
      log.push(`จบ ${name}`);
      if (fail) throw new Error(name);
      return name;
    };
    const results = Promise.allSettled([run(job('ก', 50, true)), run(job('ข', 10)), run(job('ค', 0))]);
    await vi.advanceTimersByTimeAsync(100);
    expect(log).toEqual(['เริ่ม ก', 'จบ ก', 'เริ่ม ข', 'จบ ข', 'เริ่ม ค', 'จบ ค']);
    expect((await results).map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('งานที่ค้างไม่จบ กั้นคนอื่นไม่เกินเวลาที่กำหนด', async () => {
    const run = inTurn();
    const next = vi.fn(async () => 'ได้ทำ');
    void run(() => new Promise<never>(() => {}));
    const result = run(next);

    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS - 1);
    expect(next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe('ได้ทำ');
  });

  it('นับเวลาตั้งแต่งานนั้นเริ่มทำ ไม่ใช่ตั้งแต่ต่อคิว', async () => {
    const run = inTurn();
    const last = vi.fn(async () => {});
    void run(() => new Promise<never>(() => {}));
    void run(() => new Promise<never>(() => {}));
    void run(last);

    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS * 2 - 1);
    expect(last).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(last).toHaveBeenCalledOnce();
  });
});
