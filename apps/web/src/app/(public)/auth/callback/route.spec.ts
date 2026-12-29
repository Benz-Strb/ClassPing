import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { exchange } = vi.hoisted(() => ({ exchange: vi.fn() }));
vi.mock('@/lib/supabase-server', () => ({ createServerSupabase: async () => ({ auth: { exchangeCodeForSession: exchange } }) }));
import { GET } from './route';

beforeEach(() => vi.resetAllMocks());

it('แลก OAuth code ฝั่ง server และกลับหน้าแรก', async () => {
  exchange.mockResolvedValue({ error: null });
  const response = await GET(new NextRequest('http://localhost:3000/auth/callback?code=test-code'));
  expect(exchange).toHaveBeenCalledWith('test-code');
  expect(response.headers.get('location')).toBe('/');
  expect(response.headers.get('cache-control')).toContain('no-store');
});

it.each(['', '?error=access_denied'])('ไม่มี code หรือ OAuth ถูกปฏิเสธกลับ login: %s', async (query) => {
  const response = await GET(new NextRequest(`http://localhost:3000/auth/callback${query}`));
  // ตอนใช้งานจริง request.url เป็น localhost ของเครื่องเซิร์ฟเวอร์ ใส่ที่อยู่เต็มแล้วผู้ใช้จะถูกส่งไปผิดที่
  expect(response.headers.get('location')).toMatch(/^\/login\?error=/);
  expect(exchange).not.toHaveBeenCalled();
});

it('code หมดอายุหรือแลกซ้ำกลับ login', async () => {
  exchange.mockResolvedValue({ error: new Error('expired') });
  const response = await GET(new NextRequest('http://localhost:3000/auth/callback?code=expired'));
  expect(response.headers.get('location')).toContain('/login?error=');
});

it.each([false, true])('popup กลับไปแจ้งหน้าต่างหลักและล้าง cookie: error=%s', async (failed) => {
  const attempt = '11111111-1111-4111-8111-111111111111';
  exchange.mockResolvedValue({ error: null });
  const request = new NextRequest(`http://localhost:3000/auth/callback?${failed ? 'error=denied' : 'code=ok'}`, {
    headers: { Cookie: `classping-oauth-popup=${attempt}` },
  });
  const response = await GET(request);
  expect(response.headers.get('location')).toBe(`/auth/popup?attempt=${attempt}${failed ? '&error=oauth' : ''}`);
  expect(response.cookies.get('classping-oauth-popup')?.maxAge).toBe(0);
  expect(response.headers.get('cache-control')).toContain('no-store');
});
