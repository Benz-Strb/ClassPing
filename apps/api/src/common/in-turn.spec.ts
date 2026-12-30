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

  it('งานก่อนหน้าค้าง คนที่รอครบเวลาได้รับแจ้งให้ลองใหม่ และงานไม่ถูกทำทีหลัง', async () => {
    const run = inTurn();
    let finish = () => {};
    const stuck = run(() => new Promise<string>((resolve) => (finish = () => resolve('เสร็จช้า'))));
    const job = vi.fn(async () => {});
    const waiting = run(job).catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS);
    expect(await waiting).toMatchObject({ status: 503, code: 'DB_UNAVAILABLE' });
    finish();
    expect(await stuck).toBe('เสร็จช้า');
    await vi.advanceTimersByTimeAsync(0);
    expect(job).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('งานที่ทำช้าเกินเวลารอ ไม่ถูกงานอื่นแทรกกลางคัน แล้วคิวเดินต่อเมื่อเสร็จ', async () => {
    const run = inTurn();
    let working = 0;
    let most = 0;
    const slow = (ms: number) => async () => {
      most = Math.max(most, ++working);
      await new Promise((resolve) => setTimeout(resolve, ms));
      working--;
    };
    const first = run(slow(MAX_WAIT_MS + 5_000));
    const second = run(slow(10)).catch(() => 'ไม่ได้ทำ');
    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS + 1_000);
    const third = run(slow(10));
    await vi.advanceTimersByTimeAsync(10_000);

    await expect(first).resolves.toBeUndefined();
    expect(await second).toBe('ไม่ได้ทำ');
    await expect(third).resolves.toBeUndefined();
    expect(most).toBe(1);
  });
});
