import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const expo = vi.hoisted(() => ({ hostUri: undefined as string | undefined }));
vi.mock('expo-constants', () => ({ default: { get expoConfig() { return { hostUri: expo.hostUri }; } } }));
vi.mock('./supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'token-1' } }, error: null }) } } }));
vi.mock('./session', () => ({ endSession: vi.fn() }));
beforeEach(() => { vi.resetModules(); expo.hostUri = undefined; vi.stubEnv('EXPO_PUBLIC_API_URL', ''); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

async function asked() {
  const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ data: null }));
  vi.stubGlobal('fetch', fetchMock);
  await (await import('./api')).apiFetch('/me');
  return fetchMock.mock.calls[0];
}

it.each([
  ['ตั้งที่อยู่ API ไว้ ใช้ที่ตั้งไว้ก่อน', 'https://api.example.test', '192.168.1.5:8081', 'https://api.example.test/me'],
  ['ในวง Wi-Fi ผ่านเครื่องที่โหลดแอปมา', '', '192.168.1.5:8081', 'http://192.168.1.5:8081/api/me'],
  ['ผ่าน tunnel เป็น https ไม่มีพอร์ต', '', 'abc.exp.direct', 'https://abc.exp.direct/api/me'],
  ['ไม่รู้ว่าโหลดมาจากไหน ใช้เครื่องตัวเอง', '', undefined, 'http://localhost:3001/me'],
])('%s', async (_name, env, host, url) => {
  vi.stubEnv('EXPO_PUBLIC_API_URL', env);
  expo.hostUri = host;
  const [to, init] = await asked();
  expect(String(to)).toBe(url);
  expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer token-1');
});

it('เซิร์ฟเวอร์เงียบเกิน 20 วินาที เลิกรอและบอกว่าต่อไม่ได้', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', (_url: string, { signal }: RequestInit) => new Promise((_, reject) => signal!.addEventListener('abort', () => reject(signal!.reason))));
  const settled = vi.fn();
  const waiting = (await import('./api')).apiFetch('/me').catch(settled);
  await vi.advanceTimersByTimeAsync(19_900);
  expect(settled).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200);
  await waiting;
  expect(settled).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ status: 0 }));
});
