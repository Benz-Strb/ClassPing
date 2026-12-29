import { SessionSyncRunner } from './session-sync.runner.js';
import type { SessionsService } from './sessions.service.js';

it('สร้างคาบตอนเปิดเซิร์ฟเวอร์และทุกชั่วโมง รอบที่พังไม่หยุดรอบต่อไป', async () => {
  vi.useFakeTimers();
  const syncAll = vi.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValue(undefined);
  const runner = new SessionSyncRunner({ syncAll } as unknown as SessionsService);
  runner.start();
  expect(syncAll).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
  expect(syncAll).toHaveBeenCalledTimes(3);
  runner.onModuleDestroy();
  await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
  expect(syncAll).toHaveBeenCalledTimes(3);
  vi.useRealTimers();
});
