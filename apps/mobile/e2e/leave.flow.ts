import { expect, test, type Page, type Route } from '@playwright/test';
import { allowFiles, attach, button, fail, json, leaveRequest, offline, replies, sessions, start, tab, text } from './app';

const read = { text: 'ใบรับรองแพทย์', reason: 'มีไข้สูง', documentDetails: { facility: 'คลินิกตัวอย่าง', documentDate: '2026-12-24', leaveStartDate: '2026-12-24', leaveEndDate: '2026-12-26' }, missingFields: [], nameCheck: 'match' };
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const reason = (page: Page) => page.getByRole('textbox', { name: 'เหตุผลการลา' });
const send = (page: Page) => button(page, 'ส่งคำขอลา');

async function openForm(page: Page, api: Record<string, unknown> = {}) {
  let asked = 0;
  const now = await start(page, { api: replies({ 'POST /leave-requests/preview': (route: Route) => { asked++; return json(route, read); }, ...api }) });
  await allowFiles(page);
  await tab(page, 'การลา').click();
  await button(page, 'ยื่นคำขอลา').click();
  await expect(text(page, 'คาบที่ต้องการลา')).toBeVisible();
  return { api: now, asked: () => asked };
}
async function choose(page: Page, course: RegExp, day: RegExp) {
  await page.getByRole('combobox', { name: 'รายวิชา' }).click();
  await page.getByRole('radio', { name: course }).click();
  await page.getByRole('combobox', { name: /วันและคาบเรียน|เพิ่มคาบอื่น/ }).click();
  await page.getByRole('radio', { name: day }).click();
}
const pick = async (page: Page, from: string, file: { name: string; mimeType: string; buffer: Buffer }) => {
  const chooser = page.waitForEvent('filechooser');
  await button(page, from).click();
  await (await chooser).setFiles(file);
};

test('แนบรูปจากคลังภาพหรือถ่ายใหม่ก็ได้ ชื่อไฟล์เป็น .jpg และอ่านให้เหมือนไฟล์', async ({ page }) => {
  const { asked } = await openForm(page);
  await choose(page, /CE360/, /26 ธ\.ค\./);
  await pick(page, 'คลังภาพ', { name: 'ใบรับรอง.png', mimeType: 'image/png', buffer: PICTURE });
  await expect(text(page, 'ใบรับรอง.jpg')).toBeVisible();
  await expect(reason(page)).toHaveValue('มีไข้สูง');
  await expect.poll(() => asked()).toBe(1);
  // แนบแล้ววิธีแนบซ่อนไว้ กดเปลี่ยนแล้วค่อยขึ้น กดยกเลิกก็เก็บ
  await expect(button(page, 'คลังภาพ')).toHaveCount(0);
  await button(page, 'เปลี่ยน').click();
  await expect(button(page, 'คลังภาพ')).toBeVisible();
  await button(page, 'ยกเลิก').click();
  await expect(button(page, 'คลังภาพ')).toHaveCount(0);
  await button(page, 'เปลี่ยน').click();
  await pick(page, 'ถ่ายรูป', { name: 'IMG_1.png', mimeType: 'image/png', buffer: PICTURE });
  await expect(text(page, 'IMG_1.jpg')).toBeVisible();
  await expect(page.getByText('ใบรับรอง.jpg')).toHaveCount(0);
  await expect.poll(() => asked()).toBe(2);
});

test('ไฟล์ผิดชนิด ใหญ่เกิน หรือเปิดไม่ได้ บอกเหตุผลและแนบใหม่ได้', async ({ page }) => {
  const { asked } = await openForm(page);
  await choose(page, /CE360/, /26 ธ\.ค\./);
  await pick(page, 'ไฟล์', { name: 'ใบลา.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('x') });
  await expect(text(page, 'กรุณาเลือกไฟล์ PDF, JPG หรือ PNG')).toBeVisible();
  await pick(page, 'คลังภาพ', { name: 'เสีย.png', mimeType: 'image/png', buffer: Buffer.from('ไม่ใช่รูป') });
  await expect(text(page, 'เปิดหลักฐานไม่ได้ กรุณาลองใหม่หรือเลือกวิธีแนบไฟล์อื่น')).toBeVisible();
  // ขนาดไฟล์มาจากเครื่อง เบราว์เซอร์ไม่มีให้
  const size = (bytes: number) => page.evaluate((bytes) => { Object.defineProperty(Object.prototype, 'size', { value: bytes, configurable: true, writable: true }); }, bytes);
  await size(25 * 1024 * 1024 + 1);
  await attach(page);
  await expect(text(page, 'ไฟล์หลักฐานต้องมีขนาดไม่เกิน 25 MB')).toBeVisible();
  expect(asked()).toBe(0);
  await expect(reason(page)).toHaveValue('');
  await size(25 * 1024 * 1024);
  await attach(page);
  await expect(reason(page)).toHaveValue('มีไข้สูง');
  await expect(page.getByText('ไฟล์หลักฐานต้องมีขนาดไม่เกิน 25 MB')).toHaveCount(0);
});

test('แนบหลักฐานก่อนเลือกคาบ รอเลือกคาบแล้วค่อยอ่านให้', async ({ page }) => {
  const { asked } = await openForm(page);
  await attach(page);
  await expect(text(page, 'เลือกคาบที่ต้องการลาก่อน แล้วระบบจะช่วยกรอกข้อมูลจากหลักฐานให้')).toBeVisible();
  expect(asked()).toBe(0);
  await choose(page, /CE360/, /26 ธ\.ค\./);
  await expect(reason(page)).toHaveValue('มีไข้สูง');
  // เพิ่มคาบที่สองไม่ต้องอ่านซ้ำ
  await choose(page, /CE360/, /24 ธ\.ค\./);
  await expect(button(page, /นำคาบออก.*24/)).toBeVisible();
  await expect.poll(() => asked()).toBe(1);
});

test('อ่านไม่สำเร็จกดอ่านอีกครั้งได้ ที่พิมพ์เองไม่ถูกทับ', async ({ page }) => {
  const { api } = await openForm(page, { 'POST /leave-requests/preview': fail(503, 'OCR_UNAVAILABLE', 'ระบบอ่านเอกสารไม่พร้อม') });
  await choose(page, /CE360/, /26 ธ\.ค\./);
  await attach(page);
  await expect(page.getByRole('alert').filter({ visible: true })).toHaveCount(1);
  await reason(page).fill('ปวดท้อง');
  api['POST /leave-requests/preview'] = read;
  await button(page, 'อ่านหลักฐานอีกครั้ง').click();
  await expect(text(page, 'กรอกข้อมูลจากหลักฐานให้แล้ว ตรวจอีกครั้งก่อนส่ง')).toBeVisible();
  await expect(reason(page)).toHaveValue('ปวดท้อง');
  await expect(page.getByRole('alert').filter({ visible: true })).toHaveCount(0);
  await expect(button(page, 'อ่านหลักฐานอีกครั้ง')).toHaveCount(0);
});

test('กรอกไม่ครบส่งไม่ได้ บอกทีละอย่าง ครบแล้วส่งหลายคาบในใบเดียว', async ({ page }) => {
  let body = '', turns = 0;
  const { api } = await openForm(page, {
    'POST /leave-requests/preview': { ...read, reason: '', documentDetails: { facility: '', documentDate: '', leaveStartDate: '', leaveEndDate: '' } },
    'POST /leave-requests': (route: Route) => { turns++; body = route.request().postData() ?? ''; return json(route, { id: 'l1', status: 'pending', ocrStatus: 'pending' }); },
  });
  for (const [message, next] of [
    ['กรุณาเลือกคาบที่ต้องการลา', () => choose(page, /CE360/, /26 ธ\.ค\./)],
    ['กรุณาเลือกหลักฐานการลา', () => attach(page)],
    ['กรุณาระบุเหตุผลการลา', () => reason(page).fill('  ไปหาหมอ  ')],
  ] as const) {
    await send(page).click();
    await expect(text(page, message)).toBeVisible();
    await next();
    await expect(send(page)).toBeEnabled();
  }
  expect(turns).toBe(0);
  await choose(page, /CE401/, /24 ธ\.ค\./);
  // เอาคาบแรกออกแล้วยังเหลือคาบที่สอง
  await button(page, /นำคาบออก.*26/).click();
  await expect(button(page, /นำคาบออก/)).toHaveCount(1);
  await choose(page, /CE360/, /24 ธ\.ค\./);
  api['GET /leave-requests/mine'] = [leaveRequest('l1', 'pending', sessions[0]), leaveRequest('l2', 'pending', sessions[1])];
  await send(page).click();
  await expect(text(page, 'ส่งคำขอลาแล้ว')).toBeVisible();
  await expect.poll(() => turns).toBe(1);
  expect(body).toMatch(/s2[\s\S]*s1/);
  expect(body).not.toContain('s3');
  expect(body).toContain('ไปหาหมอ');
  expect(body).not.toContain('  ไปหาหมอ');
  // เปิดฟอร์มใหม่ต้องว่าง และไม่มีคาบที่ส่งไปแล้วให้เลือก
  await button(page, 'ยื่นคำขอลา').click();
  await expect(page.getByText('ส่งคำขอลาแล้ว')).toHaveCount(0);
  await expect(reason(page)).toHaveValue('');
  await page.getByRole('combobox', { name: 'รายวิชา' }).click();
  await expect(page.getByRole('radio', { name: /CE401/ })).toHaveCount(0);
});

test('ลาครบทุกคาบแล้ว ยื่นเพิ่มไม่ได้ คาบที่ถูกปฏิเสธยื่นใหม่ได้', async ({ page }) => {
  const api = await start(page, { api: replies({ 'GET /leave-requests/mine': sessions.map((of, index) => leaveRequest(`l${index}`, 'pending', of)) }) });
  await tab(page, 'การลา').click();
  await expect(text(page, 'ไม่มีคาบที่ยื่นลาได้')).toBeVisible();
  await expect(button(page, 'ยื่นคำขอลา')).toBeDisabled();
  api['GET /leave-requests/mine'] = [{ ...leaveRequest('l0', 'rejected', sessions[0]), reviewNote: 'ไม่มีตราประทับ' }, leaveRequest('l1', 'approved', sessions[1]), leaveRequest('l2', 'pending')];
  await page.clock.fastForward('00:31');
  await tab(page, 'รายวิชา').click();
  await tab(page, 'การลา').click();
  await expect(button(page, 'ยื่นคำขอลา')).toBeEnabled();
  // เหตุผลที่อาจารย์ไม่อนุมัติอยู่ในใบนั้น
  const refused = button(page, /วิศวกรรมซอฟต์แวร์.*ไม่อนุมัติ/);
  await expect(refused).toBeVisible();
  await expect(page.getByText('ไม่มีตราประทับ').filter({ visible: true })).toHaveCount(0);
  await refused.click();
  await expect(text(page, 'ไม่มีตราประทับ')).toBeVisible();
  await button(page, 'ยื่นคำขอลา').click();
  await page.getByRole('combobox', { name: 'รายวิชา' }).click();
  await expect(page.getByRole('radio')).toHaveCount(1);
});

test('โหลดหน้าการลาไม่ได้ กดลองใหม่แล้วขึ้น', async ({ page }) => {
  const api = await start(page, { api: replies({ 'GET /leave-requests/mine': offline }) });
  await tab(page, 'การลา').click();
  await expect(text(page, 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง')).toBeVisible();
  await expect(button(page, 'ยื่นคำขอลา')).toHaveCount(0);
  api['GET /leave-requests/mine'] = [];
  await button(page, 'ลองใหม่').click();
  await expect(button(page, 'ยื่นคำขอลา')).toBeEnabled();
  await expect(text(page, 'ยังไม่มีคำขอลา')).toBeVisible();
});

test('วิชาชื่อเดียวกันคนละกลุ่ม ตัวกรองบอกรหัสและกลุ่มให้แยกออก', async ({ page }) => {
  const twin = leaveRequest('l2', 'pending', sessions[1]);
  await start(page, { api: replies({ 'GET /leave-requests/mine': [leaveRequest('l1', 'approved'), { ...twin, session: { ...twin.session, courseCode: 'CE360', courseName: 'วิศวกรรมซอฟต์แวร์', section: '002' } }] }) });
  await tab(page, 'การลา').click();
  await button(page, 'ตัวกรอง').click();
  await page.getByRole('radio', { name: 'วิศวกรรมซอฟต์แวร์ · CE360 · กลุ่ม 002' }).click();
  await button(page, 'ดู 1 ใบ').click();
  await expect(button(page, /24 ธ\.ค\. 2569.*รอตรวจ/)).toBeVisible();
  await expect(button(page, /อนุมัติแล้ว/)).toHaveCount(0);
});
