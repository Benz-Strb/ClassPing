import { expect, test, type Page, type Route } from '@playwright/test';
import { button, fail, raw, replies, start, tab, text } from './app';

const signIn = (page: Page) => button(page, /เข้าสู่ระบบด้วย Google|กำลังเข้าสู่ระบบ/);
const session = { access_token: 'a.b.c', refresh_token: 'refresh', expires_in: 3600, token_type: 'bearer', user: { id: 'u1', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' } };

// Google จำลอง: จำว่าแอปขออะไรมา แล้วพากลับไปที่แอปพร้อม answer
async function openLogin(page: Page, answer = 'code=from-google', token: (route: Route) => unknown = route => raw(route, session)) {
  const asked: URLSearchParams[] = [];
  const exchanged: { code: string; secret: string }[] = [];
  await start(page, { signedIn: false, api: replies({ auth: (route: Route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/authorize')) {
      asked.push(url.searchParams);
      const back = `${url.searchParams.get('redirect_to')}?${answer}`;
      return route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` });
    }
    if (url.pathname.endsWith('/token')) {
      const body = route.request().postDataJSON() as { auth_code: string; code_verifier: string };
      exchanged.push({ code: body.auth_code, secret: body.code_verifier });
      return token(route);
    }
    return raw(route, {});
  } }) });
  await expect(signIn(page)).toBeVisible();
  return { asked, exchanged };
}

test('เข้าสู่ระบบด้วย Google จนถึงหน้าหลัก ขอเฉพาะบัญชีมหาวิทยาลัยและให้เลือกบัญชีทุกครั้ง', async ({ page }) => {
  const { asked, exchanged } = await openLogin(page);
  await signIn(page).click();
  await expect(tab(page, 'ตารางเรียน')).toBeVisible();
  expect(Object.fromEntries(asked[0])).toMatchObject({ provider: 'google', hd: 'dpu.ac.th', prompt: 'select_account', code_challenge_method: 's256' });
  expect(new URL(asked[0].get('redirect_to')!).port).toBe(new URL(page.url()).port);
  // แลกรหัสครั้งเดียว ด้วยความลับที่เก็บไว้ในเครื่องนี้
  await expect.poll(() => exchanged).toEqual([{ code: 'from-google', secret: expect.stringMatching(/.{40,}/) }]);
  // ปิดแล้วเปิดใหม่ยังอยู่ในระบบ
  await page.goto('/');
  await expect(tab(page, 'ตารางเรียน')).toBeVisible();
  await expect.poll(() => exchanged).toHaveLength(1);
});

for (const [name, answer, token] of [
  ['กดยกเลิกที่หน้า Google', 'error=access_denied&error_description=User+denied', undefined],
  ['รหัสจาก Google หมดอายุ', 'code=old', fail(400, 'bad_code', 'expired')],
] as const) test(`${name} กลับมาหน้าเข้าสู่ระบบและกดใหม่ได้`, async ({ page }) => {
  const { asked } = await openLogin(page, answer, token);
  await signIn(page).click();
  await page.waitForURL(url => url.search !== '' || url.hash !== '').catch(() => undefined);
  await expect(signIn(page)).toBeEnabled();
  await expect(tab(page, 'ตารางเรียน')).toHaveCount(0);
  await signIn(page).click();
  await expect.poll(() => asked.length).toBe(2);
});

test('บัญชีนอกมหาวิทยาลัยหรือที่ถูกปิด กลับหน้าเข้าสู่ระบบพร้อมเหตุผล', async ({ page }) => {
  await start(page, { api: replies({ 'GET /me': fail(403, 'DOMAIN_NOT_ALLOWED', 'ไม่อนุญาต') }) });
  await expect(text(page, 'ใช้ได้เฉพาะเมล @dpu.ac.th')).toBeVisible();
  await expect(signIn(page)).toBeEnabled();
  expect(await page.evaluate(() => localStorage.getItem('sb-127-auth-token'))).toBeNull();
});

test('ระบบปิดบัญชีไว้ บอกข้อความของระบบ', async ({ page }) => {
  await start(page, { api: replies({ 'GET /me': fail(403, 'FORBIDDEN', 'บัญชีนี้ถูกปิดการใช้งาน') }) });
  await expect(text(page, 'บัญชีนี้ถูกปิดการใช้งาน')).toBeVisible();
  await expect(signIn(page)).toBeEnabled();
});

for (const motion of ['reduce', 'no-preference'] as const) test(`เลือกภาษาจากปุ่มลูกโลกก่อนเข้าสู่ระบบ (${motion})`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: motion });
  await openLogin(page);
  const globe = page.getByRole('button', { name: /^(ภาษา|Language|语言): / });
  const options = page.getByRole('radio');
  await expect(globe).toHaveAccessibleName('ภาษา: ไทย');
  await expect(options).toHaveCount(0);
  await globe.click();
  await expect(options).toHaveCount(3);
  // เครื่องหมายถูกอยู่ที่ภาษาที่ใช้อยู่ภาษาเดียว
  await expect(options.locator('svg')).toHaveCount(1);
  await expect(page.getByRole('radio', { name: 'ไทย' }).locator('svg')).toBeVisible();
  // แตะที่ว่างหรือกดปุ่มเดิมซ้ำคือปิด ภาษาไม่เปลี่ยน
  await page.mouse.click(40, 60);
  await expect(options).toHaveCount(0);
  await globe.click();
  await expect(options.first()).toBeInViewport();
  await globe.click();
  await expect(options).toHaveCount(0);
  await expect(text(page, 'เข้าสู่ระบบด้วย Google')).toBeVisible();
  await globe.click();
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(options).toHaveCount(0);
  await expect(globe).toHaveAccessibleName('Language: English');
  // คำเก่าเลื่อนออกแล้วต้องไม่เหลือซ้อนกับคำใหม่
  await expect(page.getByText('เข้าสู่ระบบด้วย Google')).toHaveCount(0);
  await expect(page.getByText('Sign in with Google')).toHaveCount(1);
  await expect(page.getByText('EN', { exact: true })).toHaveCount(1);
  await page.reload();
  await expect(globe).toHaveAccessibleName('Language: English');
});

test('กำลังไปหน้า Google กดซ้ำหรือเปลี่ยนภาษาไม่ได้', async ({ page }) => {
  await openLogin(page);
  // ค้างไว้ก่อนออกจากหน้า เหมือนเน็ตช้า
  await page.evaluate(() => { crypto.subtle.digest = () => new Promise(() => {}); });
  await signIn(page).click();
  await expect(text(page, 'กำลังเข้าสู่ระบบ…')).toBeVisible();
  await expect(signIn(page)).toBeDisabled();
  await expect(page.getByRole('button', { name: /^ภาษา: / })).toBeDisabled();
});
