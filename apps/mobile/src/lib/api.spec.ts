import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetch, apiGet, apiQuiet } from './api';
import { forgetAll } from './memory';
vi.mock('expo-constants', () => ({ default: { expoConfig: { hostUri: 'localhost:8081' } } }));
const { getSession, endSession } = vi.hoisted(() => ({ getSession: vi.fn(), endSession: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { auth: { getSession } } }));
vi.mock('./session', () => ({ endSession }));
beforeEach(() => { endSession.mockReset(); getSession.mockReset().mockResolvedValue({ data: { session: null }, error: null }); });
afterEach(() => vi.unstubAllGlobals());
it('rejects malformed successful responses with a shared error', async () => {
  for (const body of [null, {}, 'ok']) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body }));
    await expect(apiFetch('/me')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  }
});
it('preserves API permission errors', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: { code: 'FORBIDDEN', message: 'ไม่มีสิทธิ์' } }) }));
  await expect(apiFetch('/me')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN', message: 'ไม่มีสิทธิ์' });
});

it('ต่ออายุ token ไม่ได้เพราะเน็ตหลุด บอกว่าต่อเซิร์ฟเวอร์ไม่ได้ ไม่ใช่ให้เข้าสู่ระบบใหม่', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  getSession.mockResolvedValue({ data: { session: null }, error: Object.assign(new Error('x'), { name: 'AuthRetryableFetchError' }) });
  await expect(apiFetch('/me')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  expect(fetch).not.toHaveBeenCalled();
  expect(endSession).not.toHaveBeenCalled();
});
it('หมดสิทธิ์จากหน้าไหนก็กลับหน้าเข้าสู่ระบบพร้อมเหตุผล ส่วนความผิดพลาดอื่นไม่ออก', async () => {
  const reply = (status: number, code: string) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status, json: async () => ({ error: { code, message: 'ข้อความ' } }) }));
  reply(401, 'UNAUTHORIZED');
  await expect(apiFetch('/me/studies')).rejects.toMatchObject({ status: 401 });
  expect(endSession).toHaveBeenCalledExactlyOnceWith('ข้อความ');
  endSession.mockReset();
  for (const [status, code] of [[401, 'LINK_EXPIRED'], [403, 'FORBIDDEN'], [503, 'DB_UNAVAILABLE']] as const) {
    reply(status, code);
    await expect(apiFetch('/me/studies')).rejects.toMatchObject({ status });
  }
  expect(endSession).not.toHaveBeenCalled();
});

it('เนื้อหาคำตอบค้างกลางทาง ต้องหมดเวลาเหมือนกัน ไม่รอไปตลอด', async () => {
  vi.useFakeTimers();
  try {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, { signal }: RequestInit) => ({
      ok: true, status: 200,
      json: () => new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(new Error('aborted')))),
    })));
    const waiting = expect(apiFetch('/me', {}, 5_000)).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
    await vi.advanceTimersByTimeAsync(5_000);
    await waiting;
  } finally { vi.useRealTimers(); }
});
it('เน็ตหลุดระหว่างรับคำตอบคือเน็ตหลุด ส่วนคำตอบที่ไม่ใช่ JSON คือเซิร์ฟเวอร์ผิด', async () => {
  const reply = (cause: Error, ok = true) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok, status: ok ? 200 : 502, json: async () => { throw cause; } }));
  reply(new TypeError('connection lost'));
  await expect(apiFetch('/leave-requests', { method: 'POST' })).rejects.toMatchObject({ code: 'NETWORK' });
  reply(new SyntaxError('Unexpected token <'));
  await expect(apiFetch('/me')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  reply(new SyntaxError('Unexpected token <'), false);
  await expect(apiFetch('/me')).rejects.toMatchObject({ status: 502, code: 'HTTP_ERROR', message: 'เรียกระบบไม่สำเร็จ' });
});
it('แนบ token และชนิดข้อมูลให้ JSON แต่ไม่ยุ่งกับ FormData', async () => {
  getSession.mockResolvedValue({ data: { session: { access_token: 'token-1' } }, error: null });
  const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: null }) });
  vi.stubGlobal('fetch', fetch);
  await expect(apiFetch('/me/timetable', { method: 'PUT', body: '{}' })).resolves.toBeNull();
  await apiFetch('/leave-requests', { method: 'POST', body: new FormData() });
  const headers = fetch.mock.calls.map(([, init]) => init.headers as Headers);
  expect(headers.map(value => value.get('Authorization'))).toEqual(['Bearer token-1', 'Bearer token-1']);
  expect(headers.map(value => value.get('Content-Type'))).toEqual(['application/json', null]);
});

it('บอกเซิร์ฟเวอร์เงียบๆ ไม่ล้างของที่โหลดไว้ ส่วนการแก้ข้อมูลปกติล้าง', async () => {
  forgetAll();
  const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: 1 }) });
  vi.stubGlobal('fetch', fetch);
  await apiGet('/me/studies');
  await apiQuiet('/me/notices/seen', { method: 'POST', body: '{}' });
  await apiQuiet('/me/push-device', { method: 'DELETE', body: '{}' });
  await apiGet('/me/studies');
  expect(fetch).toHaveBeenCalledTimes(3);
  await apiFetch('/leave-requests', { method: 'POST' });
  await apiGet('/me/studies');
  expect(fetch).toHaveBeenCalledTimes(5);
});
