import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetch } from './api';
vi.mock('expo-constants', () => ({ default: { expoConfig: { hostUri: 'localhost:8081' } } }));
const { getSession, endSession } = vi.hoisted(() => ({ getSession: vi.fn(), endSession: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { auth: { getSession } } }));
vi.mock('./session', () => ({ endSession }));
beforeEach(() => { endSession.mockReset(); getSession.mockReset().mockResolvedValue({ data: { session: null }, error: null }); });
afterEach(() => vi.unstubAllGlobals());
it('rejects malformed successful responses with a shared error', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => null }));
  await expect(apiFetch('/me')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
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
it('หมดสิทธิ์จากหน้าไหนก็กลับหน้าเข้าสู่ระบบพร้อมเหตุผล ส่วน 403 กับ 503 ไม่ออก', async () => {
  const reply = (status: number, code: string) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status, json: async () => ({ error: { code, message: 'ข้อความ' } }) }));
  reply(401, 'UNAUTHORIZED');
  await expect(apiFetch('/me/studies')).rejects.toMatchObject({ status: 401 });
  expect(endSession).toHaveBeenCalledExactlyOnceWith('ข้อความ');
  endSession.mockReset();
  for (const [status, code] of [[403, 'FORBIDDEN'], [503, 'DB_UNAVAILABLE']] as const) {
    reply(status, code);
    await expect(apiFetch('/me/studies')).rejects.toMatchObject({ status });
  }
  expect(endSession).not.toHaveBeenCalled();
});
