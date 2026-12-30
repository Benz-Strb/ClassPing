import { beforeEach, expect, it, vi } from 'vitest';

const device = vi.hoisted(() => ({ os: 'android' }));
const createClient = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({ Platform: { get OS() { return device.os; } } }));
vi.mock('react-native-url-polyfill/auto', () => ({}));
vi.mock('./web-crypto', () => ({}));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: 'ที่เก็บของเครื่อง' }));
vi.mock('@supabase/supabase-js', () => ({ createClient }));
beforeEach(() => {
  vi.resetModules();
  createClient.mockReset();
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_URL', 'https://abc123.supabase.co');
  vi.stubEnv('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'key');
});

it('จำการเข้าสู่ระบบไว้ในเครื่องและต่ออายุเอง ใช้ชื่อเดิมคนที่เข้าอยู่จะไม่หลุด', async () => {
  const { AUTH_STORAGE_KEY } = await import('./supabase');
  expect(AUTH_STORAGE_KEY).toBe('sb-abc123-auth-token');
  expect(createClient).toHaveBeenCalledExactlyOnceWith('https://abc123.supabase.co', 'key', {
    auth: expect.objectContaining({ storage: 'ที่เก็บของเครื่อง', storageKey: AUTH_STORAGE_KEY, flowType: 'pkce', autoRefreshToken: true, persistSession: true }),
  });
});

it.each([['android', false], ['ios', false], ['web', true]])('%s อ่านลิงก์เข้าสู่ระบบจากที่อยู่เว็บเอง: %s', async (os, reads) => {
  device.os = os;
  await import('./supabase');
  expect(createClient.mock.calls[0][2].auth.detectSessionInUrl).toBe(reads);
});
