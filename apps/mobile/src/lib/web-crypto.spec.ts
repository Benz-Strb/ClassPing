import { createHash, webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('expo-crypto', () => ({
  digest: vi.fn(async (algorithm: string, data: Uint8Array) => webcrypto.subtle.digest(algorithm, data as BufferSource)),
  getRandomValues: vi.fn((list: Uint8Array) => webcrypto.getRandomValues(list)),
}));

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

// ไม่มีตัวนี้ supabase จะส่งรหัสยืนยันตอนล็อกอินแบบไม่เข้ารหัส โดยไม่มี error ให้เห็น
it('มือถือที่ไม่มี WebCrypto ล็อกอินแบบเข้ารหัสได้', async () => {
  vi.stubGlobal('crypto', undefined);
  await import('./web-crypto');
  const { createClient } = await import('@supabase/supabase-js');
  const saved = new Map<string, string>();
  const { auth } = createClient('http://db.test', 'key', {
    auth: {
      flowType: 'pkce', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
      storage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => void saved.set(key, value), removeItem: (key) => void saved.delete(key) },
    },
  });
  const { data } = await auth.signInWithOAuth({ provider: 'google', options: { skipBrowserRedirect: true } });
  const query = new URL(data.url!).searchParams;
  const verifier = JSON.parse([...saved].find(([key]) => key.endsWith('code-verifier'))![1]) as string;
  expect(query.get('code_challenge_method')).toBe('s256');
  expect(query.get('code_challenge')).toBe(createHash('sha256').update(verifier.split('/')[0]).digest('base64url'));
});

it('เบราว์เซอร์ที่มีของจริงอยู่แล้วไม่ถูกทับ', async () => {
  const { subtle, getRandomValues } = globalThis.crypto;
  await import('./web-crypto');
  expect(globalThis.crypto.subtle).toBe(subtle);
  expect(globalThis.crypto.getRandomValues).toBe(getRandomValues);
});
