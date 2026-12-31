import { expect, test, type Page, type Route } from '@playwright/test';
import { button, fail, json, offline, replies, signal, start, tab, text } from './app';

const notice = (id: string, kind: string, title: string, body: string, at: string, more = {}) => ({ id, kind, courseId: 'c1', title, body, at, seen: false, ...more });
const list = [
  notice('n4', 'checkin', 'เช็กชื่อแล้ว', 'CE360 เข้าเรียน 08:31 น.', '2026-12-24T08:31:00+07:00'),
  notice('n3', 'leave', 'ผลใบลาออกแล้ว', 'CE360 แตะเพื่อดูผล', '2026-12-23T15:00:00+07:00'),
  notice('n2', 'class', 'CE360 ย้ายห้อง', 'พฤหัสบดี 24 ธ.ค. 09:00–12:00 ห้อง 201', '2026-12-23T10:00:00+07:00', { seen: true }),
  notice('n1', 'exam', 'CE401 มีสอบกลางภาค', 'พฤหัสบดี 24 ธ.ค. 18:00–21:00 ห้อง 593', '2026-12-18T10:00:00+07:00', { courseId: 'c2', seen: true }),
];
const bell = (page: Page) => page.getByRole('button', { name: /^การแจ้งเตือน/ }).filter({ visible: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true }).filter({ visible: true });

// เซิร์ฟเวอร์จำว่าเห็นถึงเรื่องไหนแล้ว
function server(notices = list) {
  const seen: string[] = [];
  const asked: string[] = [];
  const done = (at: string) => seen.some(until => Date.parse(at) <= Date.parse(until));
  const now = () => notices.map(item => ({ ...item, seen: item.seen || done(item.at) }));
  return { seen, asked, api: replies({
    'GET /me/notices/unread': (route: Route) => json(route, { unread: now().some(item => !item.seen) }),
    'GET /me/notices': (route: Route) => { asked.push(new URL(route.request().url()).search); return json(route, now()); },
    'POST /me/notices/seen': (route: Route) => { seen.push(route.request().postDataJSON().until); return json(route, { ok: true }); },
  }) };
}

test('กระดิ่งมีจุดเมื่อมีเรื่องใหม่ เปิดดูแล้วแยกตามวัน กลับมาจุดหาย', async ({ page }) => {
  const { api, seen } = server();
  await start(page, { api });
  await expect(bell(page)).toHaveAccessibleName('การแจ้งเตือน, มีเรื่องใหม่');
  await bell(page).click();
  for (const day of ['วันนี้', 'เมื่อวาน', 'ศ. 18 ธ.ค.']) await expect(heading(page, day)).toBeVisible();
  // เปิดอยู่ยังเห็นว่าเรื่องไหนเพิ่งเข้ามา
  await expect(button(page, /^ใหม่, เช็กชื่อแล้ว, CE360 เข้าเรียน 08:31 น\., 08:31$/)).toBeVisible();
  await expect(button(page, /^CE360 ย้ายห้อง/)).toBeVisible();
  await expect.poll(() => seen).toEqual([list[0].at]);
  await button(page, 'ย้อนกลับ').click();
  await expect(bell(page)).toHaveAccessibleName('การแจ้งเตือน');
  await bell(page).click();
  await expect(button(page, /^เช็กชื่อแล้ว/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^ใหม่,/ })).toHaveCount(0);
  expect(seen).toHaveLength(1);
});

test('เปิดหน้าแรกค้างไว้ เรื่องใหม่เข้ามาแล้วจุดขึ้นเอง ดูรายการอยู่ก็ขึ้นในรายการเลย', async ({ page }) => {
  const notices = list.slice(1).map(item => ({ ...item, seen: true }));
  const { api } = server(notices);
  await start(page, { api });
  await expect(bell(page)).toHaveAccessibleName('การแจ้งเตือน');
  notices.unshift(list[0]);
  await signal(page);
  await expect(bell(page)).toHaveAccessibleName('การแจ้งเตือน, มีเรื่องใหม่');
  await bell(page).click();
  await expect(button(page, /^ใหม่, เช็กชื่อแล้ว/)).toBeVisible();
  notices.unshift(notice('n5', 'class', 'CE360 งดเรียน', 'เสาร์ 26 ธ.ค. 09:00', '2026-12-24T08:34:00+07:00'));
  await signal(page);
  await expect(button(page, /^ใหม่, CE360 งดเรียน/)).toBeVisible();
  await button(page, 'ย้อนกลับ').click();
  await expect(bell(page)).toHaveAccessibleName('การแจ้งเตือน');
});

test('กดเรื่องเช็กชื่อเข้าไปดูวิชา ย้อนกลับมาอยู่ที่รายการตรงที่เลื่อนไว้ แล้วค่อยกลับหน้าแรก', async ({ page }) => {
  const many = Array.from({ length: 40 }, (_, index) => notice(`m${index}`, 'checkin', 'เช็กชื่อแล้ว', `CE360 ครั้งที่ ${40 - index}`, new Date(Date.parse('2026-12-24T08:00:00+07:00') - index * 86_400_000 / 2).toISOString(), { seen: true }));
  await start(page, { api: server(many).api });
  await bell(page).click();
  const old = button(page, /ครั้งที่ 5,/);
  await old.scrollIntoViewIfNeeded();
  const before = await old.boundingBox();
  await old.click();
  await expect(text(page, 'ประวัติเข้าเรียน')).toBeVisible();
  await expect(heading(page, 'การแจ้งเตือน')).toHaveCount(0);
  await button(page, 'ย้อนกลับ').click();
  await expect(old).toBeVisible();
  expect((await old.boundingBox())!.y).toBeCloseTo(before!.y, 0);
  await button(page, 'ย้อนกลับ').click();
  await expect(bell(page)).toBeVisible();
});

test('ปัดกลับทีละหน้า จากวิชามาที่รายการ แล้วจากรายการมาหน้าแรก', async ({ page }) => {
  const swipe = async (to: number) => {
    await page.mouse.move(120, 500);
    await page.mouse.down();
    await page.mouse.move(to, 505, { steps: 8 });
    // หยุดนิ้วก่อนปล่อย นับตามระยะ
    await page.waitForTimeout(200);
    await page.mouse.up();
  };
  await start(page, { api: server().api });
  await bell(page).click();
  await button(page, /เช็กชื่อแล้ว/).click();
  const course = text(page, 'ประวัติเข้าเรียน');
  await expect(course).toBeVisible();
  await swipe(170);
  await expect(course).toBeVisible();
  await swipe(380);
  await expect(heading(page, 'การแจ้งเตือน')).toBeVisible();
  await expect(course).toHaveCount(0);
  await swipe(380);
  await expect(bell(page)).toBeVisible();
  await expect(heading(page, 'การแจ้งเตือน')).toHaveCount(0);
});

test('กดเรื่องใบลาไปหน้าใบลา กลับมาหน้าแรกยังอยู่ที่รายการ ส่วนคาบที่เปลี่ยนพาไปตารางเรียน', async ({ page }) => {
  await start(page, { api: server().api });
  await bell(page).click();
  await button(page, /ผลใบลาออกแล้ว/).click();
  await expect(text(page, 'ยังไม่มีคำขอลา')).toBeVisible();
  await tab(page, 'ตารางเรียน').click();
  await button(page, /CE360 ย้ายห้อง/).click();
  await expect(bell(page)).toBeVisible();
  await expect(button(page, /คาบถัดไป/)).toBeVisible();
});

test('ยังไม่มีเรื่องอะไร โหลดไม่ได้มีให้ลองใหม่ และขอเป็นภาษาที่เลือกไว้', async ({ page }) => {
  const { api, asked } = server([]);
  const works = api['GET /me/notices'];
  api['GET /me/notices'] = offline;
  await start(page, { api, lang: 'en' });
  await page.getByRole('button', { name: 'Notifications' }).filter({ visible: true }).click();
  await expect(page.getByRole('alert').filter({ visible: true })).toBeVisible();
  api['GET /me/notices'] = works;
  await button(page, 'Try again').click();
  await expect(heading(page, 'No notifications yet')).toBeVisible();
  expect(asked).toEqual(['?lang=en']);
});

test('ถามเรื่องใหม่ไม่ได้ หน้าแรกยังใช้ได้ปกติ ไม่ขึ้นข้อความผิดพลาด', async ({ page }) => {
  await start(page, { api: replies({ 'GET /me/notices/unread': fail(503, 'DB_UNAVAILABLE', 'x') }) });
  await expect(button(page, /คาบถัดไป/)).toBeVisible();
  await expect(bell(page)).toHaveAccessibleName('การแจ้งเตือน');
  await expect(page.getByRole('alert').filter({ visible: true })).toHaveCount(0);
});

test.describe('ตั้งค่าแจ้งเตือน', () => {
  const choice = (page: Page, name: string) => page.getByRole('switch', { name, exact: true }).filter({ visible: true });
  const all = 'เปิดการแจ้งเตือน';
  const settings = async (page: Page) => {
    await tab(page, 'บัญชี').click();
    await button(page, 'การแจ้งเตือน').click();
    await expect(heading(page, 'การแจ้งเตือน')).toBeVisible();
  };
  function account(off: string[]) {
    const sent: string[][] = [];
    const save = (route: Route) => { off = route.request().postDataJSON().off; sent.push(off); return json(route, { off }); };
    return { sent, save, api: replies({ 'GET /me/notices/settings': (route: Route) => json(route, { off }), 'PUT /me/notices/settings': save }) };
  }

  test('ปิดแล้วเซิร์ฟเวอร์ได้ค่าใหม่ ออกไปแล้วกลับมายังปิดอยู่ บันทึกไม่ได้สวิตช์กลับที่เดิม', async ({ page }) => {
    const { api, sent, save } = account(['exam']);
    await start(page, { api });
    await settings(page);
    await expect(choice(page, 'สอบ')).not.toBeChecked();
    for (const name of [all, 'เช็กชื่อแล้ว', 'ผลใบลา', 'คาบเรียนเปลี่ยน']) await expect(choice(page, name)).toBeChecked();
    await choice(page, 'สอบ').click();
    await choice(page, 'ผลใบลา').click();
    await expect(choice(page, 'ผลใบลา')).not.toBeChecked();
    await expect.poll(() => sent).toEqual([[], ['leave']]);
    api['PUT /me/notices/settings'] = offline;
    await choice(page, 'เช็กชื่อแล้ว').click();
    await expect(text(page, 'บันทึกไม่สำเร็จ ลองใหม่')).toBeVisible();
    await expect(choice(page, 'เช็กชื่อแล้ว')).toBeChecked();
    await expect(choice(page, 'ผลใบลา')).not.toBeChecked();
    api['PUT /me/notices/settings'] = save;
    await choice(page, 'เช็กชื่อแล้ว').click();
    await expect.poll(() => sent.at(-1)).toEqual(['leave', 'checkin']);
    await expect(text(page, 'บันทึกไม่สำเร็จ ลองใหม่')).toHaveCount(0);
    // ย้อนกลับแล้วอยู่ที่บัญชี ไปหน้าอื่นแล้วเข้ามาใหม่ยังเป็นค่าล่าสุด
    await button(page, 'ย้อนกลับ').click();
    await expect(heading(page, 'บัญชีของฉัน')).toBeVisible();
    await tab(page, 'ตารางเรียน').click();
    await settings(page);
    for (const name of ['ผลใบลา', 'เช็กชื่อแล้ว']) await expect(choice(page, name)).not.toBeChecked();
    await expect(choice(page, 'สอบ')).toBeChecked();
  });

  test('ปิดทั้งหมดทีเดียว ปิดแอปแล้วเปิดใหม่ เปิดกลับได้เรื่องเดิมที่เลือกไว้', async ({ page }) => {
    const { api, sent } = account(['exam']);
    await start(page, { api });
    await settings(page);
    await choice(page, all).click();
    await expect(choice(page, all)).not.toBeChecked();
    await expect(choice(page, 'สอบ')).toHaveCount(0);
    await expect.poll(() => sent).toEqual([['checkin', 'leave', 'class', 'exam']]);
    await page.reload();
    await settings(page);
    await expect(choice(page, all)).not.toBeChecked();
    await expect(choice(page, 'สอบ')).toHaveCount(0);
    await choice(page, all).click();
    await expect(choice(page, 'สอบ')).not.toBeChecked();
    for (const name of [all, 'เช็กชื่อแล้ว', 'ผลใบลา', 'คาบเรียนเปลี่ยน']) await expect(choice(page, name)).toBeChecked();
    await expect.poll(() => sent.at(-1)).toEqual(['exam']);
  });

  test('โหลดไม่ได้กดสวิตช์ไม่ได้ ลองใหม่แล้วใช้ได้', async ({ page }) => {
    const api = replies({ 'GET /me/notices/settings': offline });
    await start(page, { api });
    await settings(page);
    await expect(text(page, 'โหลดการตั้งค่าไม่สำเร็จ')).toBeVisible();
    for (const name of [all, 'สอบ']) await expect(choice(page, name)).toBeDisabled();
    api['GET /me/notices/settings'] = { off: [] };
    await button(page, 'ลองใหม่').click();
    for (const name of [all, 'สอบ']) await expect(choice(page, name)).toBeChecked();
  });
});
