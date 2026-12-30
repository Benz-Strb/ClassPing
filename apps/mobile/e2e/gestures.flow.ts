import { expect, test, type Page } from '@playwright/test';
import { button, replies, start, tab, text, timetable } from './app';

type Point = [number, number];
const middle = async (page: Page, name: string): Promise<Point> => { const box = (await tab(page, name).boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2]; };
const drag = async (page: Page, from: Point, to: Point, { drop = true } = {}) => {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 10 });
  if (drop) await page.mouse.up();
};
const HEADING: Record<string, string> = { ตารางเรียน: 'ตารางเรียน', รายวิชา: 'รายวิชาของฉัน', การลา: 'การลา', บัญชี: 'บัญชีของฉัน' };
// เห็นหัวของหน้านั้นหน้าเดียว หน้าแท็บอื่นไม่ค้างอยู่
const isOpen = async (page: Page, name: string) => {
  await expect(page.getByRole('heading', { name: HEADING[name], exact: true })).toBeInViewport();
  for (const other of Object.keys(HEADING)) if (other !== name) await expect(page.getByRole('heading', { name: HEADING[other], exact: true })).toHaveCount(0);
};

for (const motion of ['reduce', 'no-preference'] as const) test(`ลากแถบเมนูล่าง ปล่อยตรงไหนไปแท็บนั้น (${motion})`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: motion });
  await start(page);
  await tab(page, 'ตารางเรียน').click();
  await isOpen(page, 'ตารางเรียน');
  const [home, leave, account] = [await middle(page, 'ตารางเรียน'), await middle(page, 'การลา'), await middle(page, 'บัญชี')];
  // ระหว่างลากยังไม่เปลี่ยนหน้า
  await drag(page, home, leave, { drop: false });
  await isOpen(page, 'ตารางเรียน');
  await page.mouse.up();
  await isOpen(page, 'การลา');
  await expect(text(page, 'คำขอลาของฉัน')).toBeVisible();
  // ลากเลยขอบได้แท็บริม และเริ่มลากจากแท็บที่ไม่ได้เปิดอยู่ก็ได้
  await drag(page, await middle(page, 'รายวิชา'), [392, leave[1]]);
  await isOpen(page, 'บัญชี');
  // ลากไปแล้วกลับมาที่เดิม หรือลากขึ้น ไม่เปลี่ยนแท็บ
  await drag(page, account, home, { drop: false });
  await page.mouse.move(...account, { steps: 10 });
  await page.mouse.up();
  await isOpen(page, 'บัญชี');
  await drag(page, account, [account[0] - 20, account[1] - 120]);
  await isOpen(page, 'บัญชี');
  // ปล่อยแล้วทุกอย่างกลับที่ กดได้ตามเดิม
  await expect.poll(async () => { const [x, y] = await middle(page, 'บัญชี'); return Math.round(Math.hypot(x - account[0], y - account[1])); }).toBe(0);
  await tab(page, 'รายวิชา').click();
  await isOpen(page, 'รายวิชา');
});

for (const motion of ['reduce', 'no-preference'] as const) test(`แผ่นตัวกรอง ลากหัวแผ่นลงคือปิด ลากนิดเดียวเด้งกลับ (${motion})`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: motion });
  await start(page);
  await tab(page, 'รายวิชา').click();
  await button(page, /CE360/).click();
  await button(page, 'ตัวกรอง').click();
  const title = page.getByRole('heading', { name: 'ตัวกรอง' });
  const place = async () => { const box = (await title.boundingBox())!; return [box.x + 40, box.y + 10] as Point; };
  await expect(title).toBeInViewport();
  await page.waitForTimeout(motion === 'reduce' ? 50 : 700);
  const at = await place();
  // แผ่นตามนิ้ว ลากขึ้นไม่ขยับ
  await drag(page, at, [at[0], at[1] - 60], { drop: false });
  expect((await place())[1]).toBeCloseTo(at[1], 0);
  await page.mouse.move(at[0], at[1] + 50, { steps: 10 });
  expect((await place())[1] - at[1]).toBeGreaterThan(35);
  // หยุดนิ้วก่อนปล่อย ไม่นับเป็นการปัด
  await page.waitForTimeout(200);
  await page.mouse.move(at[0], at[1] + 50);
  await page.mouse.up();
  await expect.poll(async () => Math.round((await place())[1] - at[1])).toBe(0);
  await drag(page, at, [at[0], at[1] + 200]);
  await expect(title).toHaveCount(0);
  // แตะนอกแผ่นก็ปิด
  await button(page, 'ตัวกรอง').click();
  await expect(title).toBeInViewport();
  await page.mouse.click(200, 20);
  await expect(title).toHaveCount(0);
});

test('จอกว้าง เมนูอยู่ด้านข้างพร้อมชื่อ และใช้แป้นพิมพ์ได้', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await start(page);
  await expect(tab(page, 'รายวิชา')).toBeVisible();
  const [first, last] = [(await tab(page, 'ตารางเรียน').boundingBox())!, (await tab(page, 'บัญชี').boundingBox())!];
  expect(last.x).toBe(first.x);
  expect(last.y).toBeGreaterThan(first.y + 3 * first.height - 1);
  await expect(tab(page, 'การลา').getByText('การลา')).toBeVisible();
  await tab(page, 'การลา').focus();
  await page.keyboard.press('Enter');
  await isOpen(page, 'การลา');
  // เปิดหน้าซ้อนแล้วเมนูด้านข้างยังอยู่ กดแท็บเดิมคือกลับ
  await tab(page, 'รายวิชา').click();
  await button(page, /CE360/).click();
  await expect(button(page, 'ย้อนกลับ')).toBeVisible();
  await tab(page, 'รายวิชา').click();
  await expect(button(page, 'ย้อนกลับ')).toHaveCount(0);
  await expect(button(page, /CE360/)).toBeVisible();
});

test.describe('ตารางทั้งสัปดาห์', () => {
  const rows = [timetable.rows[0], { ...timetable.rows[0], courseCode: 'GE202', courseName: 'สถิติ', weekday: null }];
  const open = async (page: Page) => {
    await start(page, { api: replies({ 'GET /me/timetable': { ...timetable, rows } }) });
    await button(page, 'ดูทั้งสัปดาห์').click();
    await expect(text(page, 'ตารางเรียนรายสัปดาห์')).toBeVisible();
  };

  test('เห็นครบ 7 วัน บอกวิชาที่ยังไม่มีวัน แล้วปิดได้', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('heading', { name: /^วัน/ })).toHaveCount(7);
    await expect(page.getByText('ไม่มีเรียน')).toHaveCount(6);
    await expect(text(page, '13:00–15:00')).toBeVisible();
    await expect(text(page, /อีก 1 วิชายังไม่มีวันหรือเวลาครบ/)).toBeVisible();
    await button(page, 'ปิดตารางเรียน').click();
    await expect(page.getByText('ตารางเรียนรายสัปดาห์')).toHaveCount(0);
    await expect(tab(page, 'ตารางเรียน')).toBeVisible();
  });

  test('บันทึกเป็นรูป PNG ได้ สร้างไม่ได้ก็บอกและกดใหม่ได้', async ({ page }) => {
    await open(page);
    const save = button(page, 'บันทึกหรือแชร์เป็นรูป');
    await page.evaluate(() => { const real = Image.prototype.decode; Image.prototype.decode = async () => { Image.prototype.decode = real; throw new Error('สร้างรูปไม่ได้ กรุณาลองใหม่'); }; });
    await save.click();
    await expect(page.getByRole('alert').filter({ visible: true })).toHaveText('สร้างรูปไม่ได้ กรุณาลองใหม่');
    const waiting = page.waitForEvent('download');
    await save.click();
    const file = await waiting;
    expect(file.suggestedFilename()).toBe('classping-timetable.png');
    const chunks: Buffer[] = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
    const png = Buffer.concat(chunks);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    // ใหญ่พอให้ซูมอ่านได้ และเป็นแนวนอน
    const [wide, high] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    expect(wide).toBeGreaterThan(2400);
    expect(wide).toBeGreaterThan(high);
    // มีภาพจริง ไม่ใช่แผ่นเปล่า
    expect(png.length).toBeGreaterThan(20_000);
    await expect(page.getByRole('alert').filter({ visible: true })).toHaveCount(0);
    await expect(save).toBeEnabled();
  });
});
