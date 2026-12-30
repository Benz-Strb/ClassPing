import { expect, test, type Route } from '@playwright/test';
import { allowFiles, button, courses, fail, history, json, offline, replies, start, tab, text, timetable } from './app';

const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const LOST = 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง';

test.describe('โหลดบางอย่างไม่ได้ ส่วนอื่นยังใช้ได้', () => {
  test('หน้าแรก ตารางที่บันทึกโหลดไม่ได้ กดลองใหม่แล้วคาบจากตารางขึ้น', async ({ page }) => {
    const api = await start(page, { api: replies({ 'GET /me/timetable': offline, 'GET /me/reports/attendance': offline }) });
    await expect(text(page, 'โหลดตารางเรียนที่บันทึกไม่สำเร็จ')).toBeVisible();
    await expect(button(page, /คาบถัดไป.*CE360/)).toBeVisible();
    await expect(page.getByText('อัตราการเข้าเรียนรวม').filter({ visible: true })).toHaveCount(0);
    await expect(button(page, 'ดูทั้งสัปดาห์')).toHaveCount(0);
    Object.assign(api, replies());
    await button(page, 'ลองใหม่').click();
    await expect(button(page, 'ดูทั้งสัปดาห์')).toBeVisible();
    await expect(text(page, 'อัตราการเข้าเรียนรวม')).toBeVisible();
    await expect(page.getByText('โหลดตารางเรียนที่บันทึกไม่สำเร็จ')).toHaveCount(0);
  });

  test('หน้ารายวิชา ตารางหรือสถิติโหลดไม่ได้ กดลองใหม่ได้ทีละอย่าง', async ({ page }) => {
    const api = await start(page, { api: replies({ 'GET /me/timetable': offline, 'GET /me/reports/attendance': offline }) });
    await tab(page, 'รายวิชา').click();
    await expect(button(page, /CE360/)).toBeVisible();
    await expect(text(page, 'โหลดรายวิชาจากตารางที่บันทึกไม่สำเร็จ')).toBeVisible();
    await expect(text(page, 'ยังโหลดสถิติไม่ได้ กรุณาลองอีกครั้ง')).toBeVisible();
    await expect(button(page, /GE101/)).toHaveCount(0);
    api['GET /me/reports/attendance'] = replies()['GET /me/reports/attendance'];
    await button(page, 'ลองใหม่').click();
    await expect(page.getByText('ยังโหลดสถิติไม่ได้ กรุณาลองอีกครั้ง').filter({ visible: true })).toHaveCount(0);
    await expect(text(page, 'โหลดรายวิชาจากตารางที่บันทึกไม่สำเร็จ')).toBeVisible();
    api['GET /me/timetable'] = timetable;
    await button(page, 'ลองใหม่').click();
    await expect(button(page, /GE101/)).toBeVisible();
    await expect(page.getByText('โหลดรายวิชาจากตารางที่บันทึกไม่สำเร็จ').filter({ visible: true })).toHaveCount(0);
  });

  test('ไม่มีสิทธิ์ดูสถิติ พาไปหน้าบัญชีแทนการให้ลองใหม่', async ({ page }) => {
    await start(page, { api: replies({ 'GET /me/reports/attendance': fail(403, 'FORBIDDEN', 'ไม่มีสิทธิ์') }) });
    await tab(page, 'รายวิชา').click();
    await expect(text(page, 'บัญชีนี้ยังไม่มีสิทธิ์ดูสถิติการเข้าเรียน')).toBeVisible();
    await expect(button(page, 'ลองใหม่')).toHaveCount(0);
    await button(page, 'ตรวจสอบบัญชี').click();
    await expect(page.getByRole('heading', { name: 'บัญชีของฉัน' })).toBeInViewport();
  });

  test('ประวัติของวิชาโหลดไม่ได้ กดลองใหม่แล้วขึ้น', async ({ page }) => {
    const api = await start(page, { api: replies({ 'GET /me/reports/attendance/c1': offline }) });
    await tab(page, 'รายวิชา').click();
    await button(page, /CE360/).click();
    await expect(text(page, LOST)).toBeVisible();
    await expect(page.getByText('ประวัติเข้าเรียน')).toHaveCount(0);
    api['GET /me/reports/attendance/c1'] = replies()['GET /me/reports/attendance/c1'];
    await button(page, 'ลองใหม่').click();
    await expect(text(page, 'ประวัติเข้าเรียน')).toBeVisible();
    await expect(page.getByText(LOST).filter({ visible: true })).toHaveCount(0);
  });

  test('จัดการตาราง โหลดของเดิมไม่ได้ ยังไม่ให้อัปโหลดทับ', async ({ page }) => {
    const api = await start(page, { api: replies({ 'GET /me/timetable': offline }) });
    await tab(page, 'บัญชี').click();
    await button(page, /ตารางเรียน/).click();
    await expect(text(page, LOST)).toBeVisible();
    await expect(button(page, 'อัปโหลดตารางเรียน')).toHaveCount(0);
    api['GET /me/timetable'] = timetable;
    await button(page, 'ลองใหม่').click();
    await expect(text(page, timetable.identity.fullName)).toBeVisible();
    await expect(page.getByText(LOST).filter({ visible: true })).toHaveCount(0);
  });

  test('เปิดแอปตอนระบบล่ม กดลองใหม่หรือออกจากระบบได้', async ({ page }) => {
    const api = await start(page, { api: replies({ 'GET /me': fail(503, 'DB_UNAVAILABLE', 'ระบบไม่พร้อม ลองใหม่อีกครั้ง') }) });
    await expect(text(page, 'ระบบไม่พร้อม ลองใหม่อีกครั้ง')).toBeVisible();
    await expect(button(page, 'ออกจากระบบ')).toBeVisible();
    api['GET /me'] = replies()['GET /me'];
    await button(page, 'ลองใหม่').click();
    await expect(tab(page, 'ตารางเรียน')).toBeVisible();
  });
});

test.describe('ประวัติเข้าเรียนยาวและภาพเช็กชื่อ', () => {
  const many = Array.from({ length: 8 }, (_, index) => ({ ...history[0], sessionId: `m${index}`, onDate: `2026-12-0${index + 1}`, startsAt: `2026-12-0${index + 1}T09:00:00+07:00`, endsAt: `2026-12-0${index + 1}T12:00:00+07:00` }));
  const report = (rows: object[]) => ({ student: { ...(replies()['GET /me/reports/attendance/c1'] as { student: object }).student, sessions: rows } });

  test('เห็น 6 คาบล่าสุดก่อน กดดูทั้งหมดได้ กรองแล้วเห็นครบเอง', async ({ page }) => {
    await start(page, { api: replies({ 'GET /me/reports/attendance/c1': report(many) }) });
    await tab(page, 'รายวิชา').click();
    await button(page, /CE360/).click();
    const rows = page.getByLabel(/09:00–12:00, มาเรียน/).filter({ visible: true });
    await expect(rows).toHaveCount(6);
    // ที่เหลืออยู่คือคาบใหม่สุด
    await expect(rows.first()).toHaveAccessibleName(/8 ธ\.ค\./);
    await expect(rows.last()).toHaveAccessibleName(/3 ธ\.ค\./);
    await button(page, 'ตัวกรอง').click();
    await page.getByRole('radio', { name: 'มาเรียน', exact: true }).click();
    await button(page, 'ดู 8 คาบ').click();
    await expect(rows).toHaveCount(8);
    await button(page, 'เลิกกรอง มาเรียน').click();
    await expect(rows).toHaveCount(6);
    await button(page, 'ดูทั้งหมด 8 คาบ').click();
    await expect(rows).toHaveCount(8);
    await expect(page.getByText(/ดูทั้งหมด/)).toHaveCount(0);
  });

  test('เปิดดูภาพเช็กชื่อของตัวเอง ภาพหมดอายุแล้วกดโหลดใหม่ได้', async ({ page }) => {
    const row = { ...history[0], firstSeenAt: '2026-12-10T09:03:00+07:00', imageUrl: 'data:image/png;base64,AAAA' };
    const api = await start(page, { api: replies({ 'GET /me/reports/attendance/c1': report([row]) }) });
    await tab(page, 'รายวิชา').click();
    await button(page, /CE360/).click();
    await button(page, /09:00–12:00, มาเรียน/).click();
    await expect(text(page, '09:03')).toBeVisible();
    await expect(text(page, 'เปิดภาพเช็กชื่อไม่ได้')).toBeVisible();
    api['GET /me/reports/attendance/c1'] = report([{ ...row, imageUrl: PICTURE }]);
    await button(page, 'โหลดใหม่').click();
    await expect(page.getByLabel('ภาพเช็กชื่อของฉัน')).toBeVisible();
    await expect(page.getByText('เปิดภาพเช็กชื่อไม่ได้')).toHaveCount(0);
  });
});

test('มีหลายวิชาแล้วค้นหาได้ ล้างคำค้นแล้วกลับมาครบ', async ({ page }) => {
  const more = Array.from({ length: 8 }, (_, index) => ({ id: `x${index}`, code: `SC10${index}`, name: `วิชาที่ ${index}`, section: '001' }));
  await start(page, { api: replies({ 'GET /me/studies': { from: '2026-12-20', to: '2026-12-30', courses: [...courses, ...more], sessions: [] } }) });
  await tab(page, 'รายวิชา').click();
  const search = page.getByRole('textbox', { name: 'ค้นหารายวิชา' });
  const all = page.getByRole('button', { name: /(CE|SC|GE)\d{3}/ }).filter({ visible: true });
  await expect(all).toHaveCount(11);
  await expect(button(page, 'ล้างคำค้น')).toHaveCount(0);
  await search.fill(' ce ');
  await expect(all).toHaveCount(2);
  await search.fill('ภาษาอังกฤษ');
  await expect(all).toHaveCount(1);
  await search.fill('ไม่มีวิชานี้');
  await expect(text(page, 'ไม่พบรายวิชา')).toBeVisible();
  await button(page, 'ล้างคำค้น').click();
  await expect(all).toHaveCount(11);
  await expect(search).toHaveValue('');
});

test('รูปบัญชี Google โหลดไม่ได้ ใช้ตัวอักษรแรกของชื่อแทน', async ({ page }) => {
  const me = replies()['GET /me'] as object;
  await start(page, { api: replies({ 'GET /me': { ...me, avatarUrl: 'data:image/png;base64,AAAA' } }) });
  await tab(page, 'บัญชี').click();
  await expect(page.locator('img[src^="data:image/png;base64,AAAA"]')).toHaveCount(0);
  // ตัวอักษรแรกของชื่อ ทั้งในหน้าและในเมนูล่าง
  await expect(page.getByText('น', { exact: true }).filter({ visible: true })).toHaveCount(2);
  await page.reload();
  await expect(tab(page, 'บัญชี')).toBeVisible();
});

test.describe('แก้และลบตารางเรียน', () => {
  const open = async (page: Parameters<typeof tab>[0]) => {
    await tab(page, 'บัญชี').click();
    await button(page, 'จัดการตารางเรียน').click();
    await expect(text(page, timetable.identity.fullName)).toBeVisible();
  };

  test('กดลบแล้วเปลี่ยนใจ ตารางยังอยู่ ลบไม่ผ่านก็ยังอยู่พร้อมบอกเหตุผล', async ({ page }) => {
    let asked = 0, answer = false;
    page.on('dialog', dialog => void (answer ? dialog.accept() : dialog.dismiss()));
    const api = await start(page);
    api['DELETE /me/timetable'] = (route: Route) => { asked++; return fail(503, 'DB_UNAVAILABLE', 'ระบบไม่พร้อม ลองใหม่อีกครั้ง')(route); };
    await open(page);
    await button(page, 'ลบตารางเรียน').click();
    expect(asked).toBe(0);
    answer = true;
    await button(page, 'ลบตารางเรียน').click();
    await expect(text(page, 'ระบบไม่พร้อม ลองใหม่อีกครั้ง')).toBeVisible();
    await expect.poll(() => asked).toBe(1);
    await expect(button(page, 'แก้ไข')).toBeVisible();
    // เน็ตหลุดหลังส่ง แต่เซิร์ฟเวอร์ลบไปแล้ว
    api['DELETE /me/timetable'] = (route: Route) => { api['GET /me/timetable'] = null; return route.abort(); };
    await button(page, 'ลบตารางเรียน').click();
    await expect(button(page, 'อัปโหลดตารางเรียน')).toBeVisible();
    await expect(page.getByText(LOST).filter({ visible: true })).toHaveCount(0);
  });

  test('แก้วันและลบวิชาแล้วบันทึก ส่งไปเฉพาะที่เหลือ', async ({ page }) => {
    const second = { ...timetable.rows[0], courseCode: 'GE202', courseName: 'สถิติ', weekday: 1 };
    const saved = { ...timetable, rows: [timetable.rows[0], second] };
    let sent: { rows: typeof saved.rows; ownershipProof: string } | undefined;
    const api = await start(page, { api: replies({ 'GET /me/timetable': saved }) });
    api['PUT /me/timetable'] = (route: Route) => { sent = route.request().postDataJSON(); return json(route, { ...saved, ...sent, savedAt: '2026-12-24T01:40:00Z', results: [] }); };
    await open(page);
    await expect(text(page, '2 วิชา · 2 ช่วงเรียน')).toBeVisible();
    await button(page, 'แก้ไข').click();
    await button(page, 'แก้ไขวิชา GE202').click();
    await page.getByRole('combobox', { name: 'วันเรียน' }).click();
    await page.getByRole('radio', { name: 'พฤหัสบดี' }).click();
    await button(page, 'แก้ไขวิชา GE101').click();
    await button(page, 'ลบวิชา GE101').click();
    await expect(text(page, '1 วิชา · 1 ช่วงเรียน')).toBeVisible();
    await button(page, 'บันทึก').click();
    await expect(button(page, 'แก้ไข')).toBeVisible();
    await expect.poll(() => sent).toEqual({ rows: [{ ...second, weekday: 4 }], ownershipProof: 'proof' });
  });

  test('บันทึกไม่ผ่านบอกเหตุผล ที่แก้ไว้ยังอยู่ เน็ตหลุดแต่บันทึกถึงแล้วขึ้นว่าบันทึก', async ({ page }) => {
    const api = await start(page, { api: replies({ 'PUT /me/timetable': fail(400, 'BAD_REQUEST', 'ห้องเรียนไม่ถูกต้อง') }) });
    await open(page);
    await button(page, 'แก้ไข').click();
    await button(page, 'แก้ไขวิชา GE101').click();
    await page.getByRole('textbox', { name: /เวลาเลิกเรียน|เวลาสิ้นสุด/ }).fill('16:00');
    await button(page, 'บันทึก').click();
    await expect(text(page, 'ห้องเรียนไม่ถูกต้อง')).toBeVisible();
    await expect(page.getByRole('textbox', { name: /เวลาเลิกเรียน|เวลาสิ้นสุด/ })).toHaveValue('16:00');
    api['PUT /me/timetable'] = (route: Route) => {
      api['GET /me/timetable'] = { ...timetable, rows: [{ ...timetable.rows[0], endTime: '16:00' }], savedAt: '2026-12-24T01:40:00Z' };
      return route.abort();
    };
    await button(page, 'บันทึก').click();
    await expect(text(page, /บันทึกแล้ว/)).toBeVisible();
    await expect(text(page, /13:00–16:00/)).toBeVisible();
    await expect(page.getByText(LOST).filter({ visible: true })).toHaveCount(0);
  });

  test('รูปตารางเรียนที่ถ่ายไกล บอกให้ถ่ายใหม่และอัปโหลดซ้ำได้', async ({ page }) => {
    const FAR = 'ถ่ายไกลไป โปรดถ่ายใหม่';
    await start(page, { api: replies({ 'GET /me/timetable': null, 'POST /me/timetable/preview': fail(422, 'TIMETABLE_PHOTO_FAR', FAR) }) });
    await allowFiles(page);
    await tab(page, 'บัญชี').click();
    await button(page, /ตารางเรียน/).click();
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'อัปโหลดตารางเรียน').click();
    await (await chooser).setFiles([{ name: 'ตาราง.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff]) }]);
    await expect(text(page, FAR)).toBeVisible();
    await expect(button(page, 'อัปโหลดตารางเรียน')).toBeEnabled();
  });

  test('อ่านไฟล์แล้วไม่พบวิชา บอกให้ใช้รูปที่ชัดขึ้น ไม่เลือกไฟล์ก็อยู่หน้าเดิม', async ({ page }) => {
    let asked = 0;
    await start(page, { api: replies({ 'GET /me/timetable': null, 'POST /me/timetable/preview': (route: Route) => { asked++; return json(route, { identity: null, ownershipProof: null, rows: [], results: [], warnings: ['ไม่พบเลขนักศึกษา'] }); } }) });
    await allowFiles(page);
    await tab(page, 'บัญชี').click();
    await button(page, /ตารางเรียน/).click();
    const upload = async (files: { name: string; mimeType: string; buffer: Buffer }[]) => {
      const chooser = page.waitForEvent('filechooser');
      await button(page, /อัปโหลด/).click();
      await (await chooser).setFiles(files);
    };
    await upload([]);
    await expect(button(page, 'อัปโหลดตารางเรียน')).toBeEnabled();
    expect(asked).toBe(0);
    await upload([{ name: 'ตาราง.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }]);
    await expect(text(page, 'ยังไม่พบรายวิชาในไฟล์นี้')).toBeVisible();
    await expect(text(page, 'ไม่พบเลขนักศึกษา')).toBeVisible();
    await expect(button(page, 'บันทึก')).toHaveCount(0);
    await expect(button(page, 'อัปโหลดใหม่')).toBeEnabled();
  });
});
