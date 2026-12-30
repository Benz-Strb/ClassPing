import { stopOnSignal } from './stop-on-signal.js';

const GRACE_MS = 8_000;

describe('stopOnSignal', () => {
  let exits: number[];
  let remove: () => void;

  function start(close: () => Promise<void>) {
    remove = stopOnSignal({ close }, { graceMs: GRACE_MS, exit: (code) => exits.push(code) });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    exits = [];
  });

  afterEach(() => {
    remove();
    vi.useRealTimers();
  });

  it.each(['SIGTERM', 'SIGINT'] as const)('ได้ %s ปิดงานที่ค้างให้จบก่อนแล้วออก', async (signal) => {
    let finish = () => {};
    start(() => new Promise<void>((resolve) => (finish = resolve)));

    process.emit(signal);
    await vi.advanceTimersByTimeAsync(GRACE_MS - 1);
    expect(exits).toEqual([]);

    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(exits).toEqual([0]);
  });

  it('ปิดไม่จบ (Redis ล่มอยู่) ครบเวลาแล้วออกเลย', async () => {
    start(() => new Promise<void>(() => {}));

    process.emit('SIGTERM');
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    expect(exits).toEqual([1]);
  });

  it('ปิดแล้วพัง ออกด้วยรหัสไม่ปกติ', async () => {
    start(() => Promise.reject(new Error('พัง')));

    process.emit('SIGTERM');
    await vi.advanceTimersByTimeAsync(0);
    expect(exits).toEqual([1]);
  });

  it('สั่งปิดซ้ำ ปิดแค่รอบเดียว', async () => {
    const close = vi.fn(() => new Promise<void>(() => {}));
    start(close);

    process.emit('SIGTERM');
    process.emit('SIGINT');
    process.emit('SIGTERM');
    expect(close).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(GRACE_MS * 2);
    expect(exits).toEqual([1]);
  });
});
