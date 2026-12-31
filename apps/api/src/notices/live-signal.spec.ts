import { Logger } from '@nestjs/common';
import type { AppConfig } from '../config/config.js';
import { LiveSignal } from './live-signal.js';

const live = new LiveSignal({ supabaseUrl: 'https://x.supabase.co', supabaseServiceRoleKey: 'secret-key' } as AppConfig);

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('ส่งสัญญาณเปล่าให้แต่ละคน รวมเป็นคำขอเดียว คนซ้ำส่งครั้งเดียว', async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 202 }));
  vi.stubGlobal('fetch', fetch);
  await live.tell(['a', 'b', 'a']);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0];
  expect([url, init.method, (init.headers as Record<string, string>).apikey]).toEqual(['https://x.supabase.co/realtime/v1/api/broadcast', 'POST', 'secret-key']);
  expect(JSON.parse(init.body as string)).toEqual({ messages: ['a', 'b'].map((id) => ({ topic: `notices-${id}`, event: 'new', payload: {} })) });
});

it('ไม่มีใครต้องบอก ไม่ส่ง', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await live.tell([]);
  expect(fetch).not.toHaveBeenCalled();
});

it('ส่งไม่ได้แค่เขียน log ไม่มีกุญแจหรือรหัสคนติดไป แจ้งเตือนที่เหลือต้องทำงานต่อ', async () => {
  const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response('too many', { status: 429 })));
  await expect(live.tell(['student-1'])).resolves.toBeUndefined();
  await expect(live.tell(['student-1'])).resolves.toBeUndefined();
  expect(warned).toHaveBeenCalledTimes(2);
  expect(String(warned.mock.calls[1][0])).toContain('429');
  expect(warned.mock.calls.join()).not.toMatch(/student-1|secret-key/);
});
