import { expect, type BrowserContext, type Page, type Route } from '@playwright/test';

export const backend = 'http://127.0.0.1:3211';

export type Account = 'teacher' | 'student' | 'admin' | 'wrong-domain' | 'revoked' | 'outage';

export async function setSession(context: BrowserContext, account: Account, expiresIn = 3600) {
  const expiresAt = Math.floor(Date.now() / 1000) + expiresIn;
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = {
    id: 'e2e-user',
    email: `${account}@example.test`,
    aud: 'authenticated',
    user_metadata: {},
    app_metadata: {},
  };
  // Supabase's HS256 claims path validates the session with the local /auth/v1/user fixture.
  const signature = Buffer.from(account).toString('base64url');
  const accessToken = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ exp: expiresAt, sub: user.id })}.${signature}`;
  await context.addCookies([{
    name: 'sb-127-auth-token',
    value: `base64-${encode({
      access_token: accessToken,
      refresh_token: 'local-refresh',
      expires_at: expiresAt,
      expires_in: expiresIn,
      token_type: 'bearer',
      user,
    })}`,
    domain: '127.0.0.1',
    path: '/',
  }]);
}

type Reply = unknown | ((route: Route) => unknown);
export const fail = (status: number, code: string, message: string) => (route: Route) => route.fulfill({ status, json: { error: { code, message } } });
export const json = (route: Route, data: unknown) => route.fulfill({ json: { data } });

// เปิดหน้าเว็บด้วยระบบจำลอง คืนรายการที่หน้าเว็บส่งไปแก้ข้อมูล คำตอบใน replies เปลี่ยนได้ระหว่างเทสต์
export async function open(context: BrowserContext, page: Page, account: Account, path: string, replies: Record<string, Reply>) {
  const sent: [string, unknown][] = [];
  await setSession(context, account);
  await page.route((url) => url.origin === backend && !['/me', '/health'].includes(url.pathname) && !url.pathname.startsWith('/auth/'), (route) => {
    const request = route.request();
    const name = `${request.method()} ${new URL(request.url()).pathname}`;
    // ไฟล์ที่อัปโหลดไม่ใช่ JSON เก็บแค่ว่าส่งแล้ว
    const upload = request.headers()['content-type']?.startsWith('multipart/');
    if (request.method() !== 'GET') sent.push([name, upload ? 'file' : request.postDataJSON()]);
    if (!(name in replies)) return fail(404, 'NOT_FOUND', `ไม่มีข้อมูลจำลองของ ${name}`)(route);
    const reply = replies[name];
    return typeof reply === 'function' ? reply(route) : json(route, reply);
  });
  // วิดีโอจำลองไม่มีภาพจริง ถ้าต่อเสร็จก่อนหน้าโหลดครบ เบราว์เซอร์จะรอภาพแรกไม่จบ
  await page.goto(path, { waitUntil: path.startsWith('/live/') ? 'domcontentloaded' : 'load' });
  await expect(page.locator('main').first()).toBeVisible();
  return sent;
}
