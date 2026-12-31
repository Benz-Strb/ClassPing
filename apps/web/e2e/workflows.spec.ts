import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Locator, type Page, type Route } from '@playwright/test';
import { backend, setSession } from './site';

const course = { id: 'course-1', code: 'CS101', name: 'วิชาทดสอบ', section: null };
const startsAt = '2026-12-11T02:00:00Z';
const endsAt = '2026-12-11T04:00:00Z';
const student = { studentCode: '66000001', fullName: 'นักศึกษาทดสอบ' };

async function mockCourse(page: Page) {
  await page.route(`${backend}/courses/${course.id}`, (route) =>
    route.fulfill({ json: { data: course } }),
  );
}

test('signed-out visitors are redirected to login', async ({ page }) => {
  await page.goto('/courses');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeVisible();
});

test('shows an actionable error when the login popup is blocked', async ({ page }) => {
  await page.addInitScript(() => { window.open = () => null; });
  await page.goto('/login');
  await page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' }).click();
  await expect(page.getByText(/เบราว์เซอร์บล็อกป๊อปอัป/)).toBeVisible();
});

// เลือกบัญชีในป๊อปอัปสำเร็จ โดยไม่ต้องเปิด Google จริง
async function signInByPopup(context: BrowserContext, page: Page) {
  await page.addInitScript(() => {
    window.open = () => ({ resizeTo() {}, moveTo() {}, focus() {}, close() {}, location: { replace() {} } }) as unknown as Window;
  });
  await page.goto('/login');
  await page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' }).click();
  await expect(page.getByRole('button', { name: 'กำลังเลือกบัญชี...' })).toBeVisible();
  await setSession(context, 'teacher');
  const attempt = (await context.cookies('http://127.0.0.1:3210/auth')).find(({ name }) => name === 'classping-oauth-popup')!.value;
  await page.evaluate((id) => new BroadcastChannel(`classping-login-${id}`).postMessage({ type: 'classping:oauth', attempt: id }), attempt);
}

for (const [device, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`the login drop lands on the profile picture and opens the site: ${device}`, async ({ context, page }) => {
    await page.setViewportSize(viewport);
    await signInByPopup(context, page);
    const drop = page.locator('.login-drop');
    await expect(drop).toHaveAttribute('data-burst', 'true', { timeout: 14_000 });
    const landed = await drop.evaluate((cover) => {
      const style = getComputedStyle(cover);
      return { x: parseFloat(style.getPropertyValue('--burst-x')), y: parseFloat(style.getPropertyValue('--burst-y')) };
    });
    await expect(drop).toHaveCount(0);
    await expect(page).toHaveURL('/');
    const avatar = (await page.locator(device === 'desktop' ? '.cp-side [data-login-target]' : '.cp-topbar [data-login-target]').boundingBox())!;
    expect(Math.abs(landed.x - avatar.x - avatar.width / 2)).toBeLessThan(2);
    expect(Math.abs(landed.y - avatar.y - avatar.height / 2)).toBeLessThan(2);
    await page.mouse.click(landed.x, landed.y);
    await expect(page.getByRole('button', { name: 'ออกจากระบบ' })).toBeVisible();
  });
}

for (const [device, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`signing out plays the drop backwards into the login logo, without the clock: ${device}`, async ({ context, page }) => {
    await page.setViewportSize(viewport);
    await setSession(context, 'teacher');
    await page.goto('/');
    const avatar = page.locator(device === 'desktop' ? '.cp-side [data-login-target]' : '.cp-topbar [data-login-target]');
    await avatar.click();
    await page.getByRole('button', { name: 'ออกจากระบบ' }).click();
    await expect(page.locator('.login-drop[data-scene="leave"]')).toBeVisible();
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-returning', 'done');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator('.login-drop')).toHaveCount(0);
    await expect(page.locator('.signin-clock-intro')).toBeHidden({ timeout: 1 });
    await expect(page.getByRole('heading', { name: 'ClassPing' }).getByRole('img')).toBeVisible();
    await expect(page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeEnabled();
    expect((await context.cookies()).some(({ name }) => name.startsWith('sb-'))).toBe(false);

    // เปิดหน้าใหม่ตามปกติ ไม่เล่นฉากค้างจากรอบก่อน
    await page.reload();
    await expect(html).not.toHaveAttribute('data-returning');
    await expect(page.locator('.signin-clock-intro')).toBeVisible();
  });
}

test('signing out with reduced motion goes straight to login', async ({ context, page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setSession(context, 'teacher');
  await page.goto('/');
  await page.locator('.cp-side [data-login-target]').click();
  await page.getByRole('button', { name: 'ออกจากระบบ' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('html')).not.toHaveAttribute('data-returning');
  await expect(page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeEnabled();
});

test('the opening clock does not play again when the login button loses focus', async ({ page }) => {
  await page.goto('/login');
  const clock = page.locator('.signin-clock-intro');
  await expect(clock).toBeHidden();
  const button = page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' });
  await button.focus();
  await button.blur();
  await page.waitForTimeout(100);
  await expect(clock).toBeHidden({ timeout: 1 });
});

test('signing in with reduced motion opens the site without the drop', async ({ context, page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signInByPopup(context, page);
  await expect(page).toHaveURL('/');
  await expect(page.locator('.login-drop')).toHaveCount(0);
  await expect(page.locator('.cp-side')).toBeVisible();
});

test('the login button shows the Google logo in its own colours on white', async ({ page }) => {
  await page.goto('/login');
  const button = page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' });
  await expect(button).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  expect(await button.locator('svg path').evaluateAll((paths) => paths.map((path) => path.getAttribute('fill')))).toEqual(['#4285F4', '#34A853', '#FBBC05', '#EA4335']);
});

test('student web sessions are redirected to login with the app message', async ({ context, page }) => {
  await setSession(context, 'student');
  await page.goto('/leave');
  await expect(page).toHaveURL(/\/login\?error=/);
  await expect(page.getByText(/นักศึกษาใช้แอป ClassPing/)).toBeVisible();
});

for (const decision of ['approved', 'rejected'] as const) {
  test(`teacher reviews a leave request: ${decision}`, async ({ context, page }) => {
    await setSession(context, 'teacher');
    let status: 'pending' | 'approved' | 'rejected' = 'pending';
    const request = {
      id: 'leave-1',
      session: { courseCode: course.code, courseName: course.name, startsAt, endsAt },
      student: { fullName: student.fullName, studentId: student.studentCode },
      reason: 'พบแพทย์',
      ocrStatus: 'completed',
      createdAt: startsAt,
      attachments: [],
    };
    await page.route(`${backend}/leave-requests/review`, (route) =>
      route.fulfill({ json: { data: [{ ...request, status }] } }),
    );
    await page.route(`${backend}/leave-requests/${request.id}/review`, (route) => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().postDataJSON()).toEqual({ decision, reviewNote: 'ตรวจเอกสารแล้ว' });
      status = decision;
      return route.fulfill({ json: { data: { ...request, status } } });
    });

    await page.goto('/leave/review');
    await openLeave(page, student.fullName);
    await expect(page.getByRole('heading', { name: student.fullName })).toBeVisible();
    await page.getByRole('textbox', { name: /หมายเหตุถึงนักศึกษา/ }).fill('ตรวจเอกสารแล้ว');
    await page.getByRole('button', { name: decision === 'approved' ? 'อนุมัติ' : 'ไม่อนุมัติ', exact: true }).click();
    await expect(page.getByText(decision === 'approved' ? 'อนุมัติแล้ว' : 'ไม่อนุมัติ', { exact: true })).toBeVisible();
  });
}

const attendanceRow = {
  ...student, faceEnrolled: true, status: 'present', absentByTime: false,
  firstSeenAt: startsAt, confidence: null, imageUrl: null, updatedBy: null, reviewReason: null,
  outOfRoom: { totalSeconds: 0, minutes: 0, label: null, trips: [] },
};
const attendance = {
  session: { onDate: '2026-12-11', startsAt, endsAt, roomName: 'ห้อง 1', status: 'ended', recorded: true },
  rows: [attendanceRow], unknown: [], tripReviews: [], unknownTrips: [],
};

test('teacher updates a recorded attendance status', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const path = `${backend}/sessions/session-1/attendance`;
  await page.route(path, (route) => route.fulfill({ json: { data: attendance } }));
  await page.route(`${path}/${student.studentCode}`, (route) => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON()).toEqual({ status: 'late' });
    return route.fulfill({ json: { data: { ...attendance, rows: [{ ...attendanceRow, status: 'late' }] } } });
  });

  await page.goto(`/courses/${course.id}/checkin/session-1`);
  await expect(page.getByText(student.fullName, { exact: true })).toBeVisible();
  await page.getByRole('combobox').selectOption('late');
  await expect(page.getByText(/มา 0 · สาย 1/)).toBeVisible();
});

const emptyReport = {
  course, filter: { kind: 'all' }, sessions: [], students: [],
  summary: {
    totalSessions: 0, totalStudents: 0, attendanceRate: 0,
    counts: { present: 0, late: 0, absent: 0, leave: 0, pending: 0, total: 0 },
  },
};

const exportPath = `${backend}/courses/${course.id}/reports/attendance`;
const exportColumn = (label: string, width = 60, align = 'left') => ({ label, width, align });
const exportCode = [exportColumn('รหัสนักศึกษา', 80), exportColumn('ชื่อ-นามสกุล', 140)];
const gridTable = {
  part: 'grid', title: 'ตารางเช็กชื่อ', note: 'อัตรานับใบลาที่อนุมัติด้วย', total: 1,
  columns: [...exportCode, exportColumn('11/12', 40, 'center'), exportColumn('เข้า (ครั้ง)', 60, 'right'), exportColumn('อัตรา', 50, 'right')],
  rows: [[student.studentCode, student.fullName, ['มา', 'present', ''], '30/32', ['93.8%', '', 'strong', 93.8]]],
  foot: [['นักศึกษาที่มา (คน)', '', '1', '30/32', ''], ['อัตราของวัน', '', '100%', '', '93.8%']],
};
const logTable = { ...gridTable, part: 'log', title: 'รายครั้ง', columns: [...exportCode, exportColumn('ผล')], rows: [[student.studentCode, student.fullName, ['มา', 'present', '']]], foot: [], note: '', total: 900 };

function exportPreview(format: string, parts: string[], change: object = {}) {
  const tables = [gridTable, logTable].filter((table) => parts.includes(table.part));
  return {
    fileName: `CS101-รายงานการเข้าเรียน-2026-12-25.${format}`, exportedAt: '25 ธ.ค. 2569 09:40', course,
    students: 1, sessions: 33, rows: tables[0]?.total ?? 1, parts,
    summary: {
      kpis: [{ label: 'อัตราเข้าเรียน', value: '93.8%', ink: 'strong' }, { label: 'มา', value: '30', ink: '' }],
      counts: { present: 30, late: 0, absent: 2, leave: 0, pending: 0, total: 32 },
      info: [['นักศึกษา', '1 คน']], rules: [['สาย', 'มาหลังเริ่มคาบเกิน 15 นาที']], lowest: [],
    },
    tables: format === 'pdf' ? [] : tables,
    pages: format === 'pdf' ? [{ part: 'summary' }, gridTable, gridTable] : [],
    pageCount: format === 'pdf' ? 3 : 0,
    ...change,
  };
}

async function mockExport(page: Page, change: object = {}) {
  await mockCourse(page);
  const counts = { ...emptyReport.summary.counts, present: 1, total: 1 };
  const session = { sessionId: 'session-1', kind: 'class', title: null, roomName: 'ห้อง 1', onDate: '2025-12-11', startsAt: '2025-12-11T02:00:00Z', endsAt: '2025-12-11T04:00:00Z', source: 'schedule', counts, attendanceRate: 100, records: [] };
  const report = { ...emptyReport, sessions: [session], students: [{ ...student, userId: null, counts, totalSessions: 1, attendanceRate: 100, outOfRoomSeconds: 0, sessions: [] }] };
  await page.route((url) => url.href.split('?')[0] === exportPath, (route) => route.fulfill({ json: { data: report } }));
  await page.route(`${exportPath}/preview*`, (route) => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: { data: exportPreview(query.get('format')!, query.get('parts')!.split(',').filter((part) => query.get('format') !== 'pdf' || part !== 'log'), change) } });
  });
}

for (const [format, name] of [['xlsx', 'Excel'], ['pdf', 'PDF'], ['csv', 'CSV']] as const) {
  test(`teacher downloads an attendance report as ${format}`, async ({ context, page }) => {
    await setSession(context, 'teacher');
    await mockExport(page);
    await page.route(`${exportPath}/${format}?*`, (route) => {
      expect(route.request().headers().authorization).toMatch(/^Bearer /);
      expect(new URL(route.request().url()).searchParams.get('students')).toBe(student.studentCode);
      return route.fulfill({ body: `file-${format}`, contentType: 'application/octet-stream' });
    });

    // ตัวกรองที่เลือกในหน้ารายงานตามมาด้วย
    await page.goto(`/courses/${course.id}/reports`);
    await page.getByRole('combobox', { name: 'นักศึกษา' }).selectOption(student.studentCode);
    await page.getByRole('link', { name: 'ส่งออก' }).click();
    await expect(page.getByRole('button', { name: /^รายชื่อ/ })).toContainText(student.fullName);
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await expect(page.getByRole('complementary', { name: 'ไฟล์ที่จะได้' })).toContainText(`.${format}`);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: `ดาวน์โหลด ${name}` }).click()]);
    expect(download.suggestedFilename()).toBe(`CS101-รายงานการเข้าเรียน-2026-12-25.${format}`);
    expect(await readFile(await download.path(), 'utf8')).toBe(`file-${format}`);
  });
}

test('export filters reach the server and can be cleared', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockExport(page);
  await page.goto(`/courses/${course.id}/reports/export`);
  const card = page.getByRole('complementary', { name: 'ไฟล์ที่จะได้' });
  await expect(card).toContainText('ไม่ได้กรอง');
  await page.getByRole('group', { name: 'อัตราเข้าเรียน' }).getByRole('button', { name: 'ต่ำกว่า' }).click();
  await page.getByLabel('ขาดตั้งแต่ (ครั้ง)').fill('2');
  await page.getByRole('button', { name: /^รายชื่อ/ }).click();
  await page.getByRole('checkbox', { name: new RegExp(student.fullName) }).check();
  await page.keyboard.press('Escape');
  const asked = page.waitForRequest((request) => request.url().includes('/preview?') && request.url().includes('results=late'));
  await page.getByRole('group', { name: 'ผล', exact: true }).getByRole('button', { name: 'สาย' }).click();
  expect(Object.fromEntries(new URL((await asked).url()).searchParams)).toMatchObject({ rateBelow: '80', minAbsent: '2', students: student.studentCode, results: 'late', format: 'xlsx' });
  await expect(card).toContainText('อัตราต่ำกว่า 80%');
  await page.getByRole('button', { name: 'ล้างตัวกรอง' }).click();
  await expect(card).toContainText('ไม่ได้กรอง');
});

test('export preview opens as a pop-up with daily totals and closes every way', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockExport(page);
  await page.goto(`/courses/${course.id}/reports/export`);
  const open = page.getByRole('button', { name: 'ดูตัวอย่าง' });
  const dialog = page.getByRole('dialog');
  await open.click();
  await expect(dialog.getByRole('heading', { name: /xlsx$/ })).toBeFocused();
  await dialog.getByRole('button', { name: 'ตารางเช็กชื่อ' }).click();
  await expect(dialog.getByRole('row', { name: /นักศึกษาที่มา \(คน\)/ })).toContainText('1');
  await expect(dialog.getByRole('row', { name: /อัตราของวัน/ })).toContainText('100%');
  // จำนวนครั้งมาก่อนอัตรา
  await expect(dialog.getByRole('columnheader').filter({ hasText: /เข้า|อัตรา/ })).toHaveText(['เข้า (ครั้ง)', 'อัตรา']);
  await dialog.getByRole('button', { name: 'รายครั้ง' }).click();
  await expect(dialog.getByText('ตัวอย่างแสดง 1 แถวแรก ไฟล์จริงมีครบ 900 แถว')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  await dialog.getByRole('button', { name: 'ปิดตัวอย่าง' }).click();
  await expect(dialog).toHaveCount(0);
  await open.click();
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await open.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/reports\/export/);
});

test('export preview closed twice stays on the page and shows download errors on top', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockExport(page);
  await page.route(`${exportPath}/xlsx?*`, (route) => route.fulfill({ status: 500 }));
  await page.goto(`/courses/${course.id}/reports`);
  await page.getByRole('link', { name: 'ส่งออก' }).click();
  await page.getByRole('button', { name: 'ดูตัวอย่าง' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'ดาวน์โหลด Excel' }).click();
  // กดได้จริง แปลว่าไม่ได้อยู่ใต้กล่อง
  const toast = dialog.getByRole('alert');
  await page.waitForTimeout(300);
  // หยุดดูระหว่างพับ (ช่วงต้นพับเร็วที่สุด) ไม่นับเฟรม เพราะเครื่องช้าได้เฟรมน้อย
  const folding = toast.evaluate((element) => new Promise<number>((resolve) => {
    const full = element.getBoundingClientRect().height;
    new MutationObserver(() => {
      const [leaving] = element.getAnimations();
      if (!leaving) return resolve(-1);
      leaving.pause();
      leaving.currentTime = 25;
      resolve(element.getBoundingClientRect().height / full);
    }).observe(element, { attributeFilter: ['data-leaving'] });
  }));
  await toast.getByRole('button', { name: 'ปิดการแจ้งเตือน' }).click();
  const height = await folding;
  expect(height).toBeGreaterThan(0.05);
  expect(height).toBeLessThan(0.9);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'ปิดตัวอย่าง' }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(dialog).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/reports\/export/);
});

test('PDF preview fits a phone screen', async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setSession(context, 'teacher');
  await mockExport(page);
  await page.goto(`/courses/${course.id}/reports/export`);
  await page.getByRole('button', { name: /^PDF/ }).click();
  await expect(page.getByRole('complementary', { name: 'ไฟล์ที่จะได้' })).toContainText('3 หน้า');
  await page.getByRole('button', { name: 'ดูตัวอย่าง' }).click();
  const paper = page.getByRole('article', { name: 'หน้า 1' });
  await expect(paper).toBeVisible();
  expect((await paper.boundingBox())!.width).toBeLessThanOrEqual(390);
  await page.getByRole('dialog').getByRole('button', { name: 'ตารางเช็กชื่อ' }).click();
  await expect(page.getByRole('article', { name: 'หน้า 2' })).toBeInViewport();
});

for (const role of ['teacher', 'admin'] as const) {
  test(`leave reasons are ${role === 'teacher' ? 'offered to' : 'hidden from'} the ${role} when exporting`, async ({ context, page }) => {
    await setSession(context, role);
    await mockExport(page);
    await page.goto(`/courses/${course.id}/reports/export`);
    await expect(page.getByRole('checkbox', { name: 'นาทีที่มาสาย' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'เหตุผลการลา' })).toHaveCount(role === 'teacher' ? 1 : 0);
  });
}

test('export explains why there is no file', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockExport(page, { students: 0 });
  await page.goto(`/courses/${course.id}/reports/export`);
  await expect(page.getByText('ไม่พบข้อมูลตามตัวกรองนี้')).toBeVisible();
  await expect(page.getByRole('button', { name: 'ดูตัวอย่าง' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'ดาวน์โหลด Excel' })).toBeDisabled();
});

test('teacher filters a report by date range and clears every filter', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const asked: string[] = [];
  await page.route(`${backend}/courses/${course.id}/reports/attendance*`, (route) => {
    asked.push(new URL(route.request().url()).search);
    return route.fulfill({ json: { data: emptyReport } });
  });
  await page.goto(`/courses/${course.id}/reports?kind=exam&startDate=2026-12-11&endDate=2026-12-11&studentCode=66000009`);
  const range = page.getByRole('button', { name: /^ช่วงวันที่/ });
  await expect(range).toHaveText('11 ธ.ค. 2569');
  await expect(page.getByRole('combobox', { name: 'นักศึกษา' })).toHaveValue('66000009');

  // กดวันหลังก่อนวันแรกก็ได้ช่วงที่ถูก และยังไม่โหลดจนกว่าจะเลือกครบ
  await range.click();
  await page.getByRole('button', { name: '18 ธ.ค. 2569', exact: true }).click();
  await expect(page.getByText('เลือกวันสุดท้าย')).toBeVisible();
  expect(asked.some((query) => query.includes('2026-12-18'))).toBe(false);
  await page.getByRole('button', { name: '14 ธ.ค. 2569', exact: true }).click();
  await expect(range).toHaveText('14–18 ธ.ค. 2569');
  await expect.poll(() => asked.at(-1)).toBe('?kind=exam&startDate=2026-12-14&endDate=2026-12-18&studentCode=66000009');

  await page.getByRole('button', { name: 'ล้างตัวกรอง' }).click();
  await expect(range).toHaveText('ทุกวัน');
  await expect(page.getByRole('combobox', { name: 'ประเภท', exact: true })).toHaveValue('all');
  await expect(page.getByRole('button', { name: 'ล้างตัวกรอง' })).toHaveCount(0);
});

test('report minutes out of the room match the attendance page', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const counts = { ...emptyReport.summary.counts, present: 1, total: 1 };
  const report = { ...emptyReport, students: [{ ...student, userId: null, counts, totalSessions: 1, attendanceRate: 100, outOfRoomSeconds: 119, sessions: [] }] };
  await page.route(`${backend}/courses/${course.id}/reports/attendance*`, (route) => route.fulfill({ json: { data: report } }));
  await page.goto(`/courses/${course.id}/reports`);
  // 1 นาที 59 วินาที นับเป็น 1 นาทีเหมือนหน้าเช็กชื่อ แอป และไฟล์ส่งออก
  await expect(page.getByRole('row', { name: new RegExp(student.fullName) }).getByRole('cell').nth(6)).toHaveText('1');
});

test('teacher narrows the roster by status and search, then clears both', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const late = { ...attendanceRow, studentCode: '66000002', fullName: 'คนมาสาย', status: 'late' };
  await page.route(`${backend}/sessions/session-1/attendance`, (route) => route.fulfill({ json: { data: { ...attendance, rows: [attendanceRow, late] } } }));
  await page.goto(`/courses/${course.id}/checkin/session-1`);
  const first = page.getByText(student.fullName, { exact: true });
  await expect(first).toBeVisible();
  await page.getByRole('button', { name: '1 สาย' }).click();
  await expect(first).toHaveCount(0);
  await page.getByRole('button', { name: 'เลิกกรอง สาย' }).click();
  await expect(first).toBeVisible();
  await page.getByRole('searchbox').fill('66000002');
  await expect(first).toHaveCount(0);
  await page.getByRole('button', { name: 'ล้างคำค้น' }).click();
  await expect(first).toBeVisible();
  await expect(page.getByRole('searchbox')).toBeFocused();
});

test('admin changes a user role', async ({ context, page }) => {
  await setSession(context, 'admin');
  const user = {
    id: 'student-1', email: 'student@example.test', fullName: student.fullName,
    role: 'student', studentId: student.studentCode, hasFace: false,
  };
  await page.route(`${backend}/admin/users`, (route) =>
    route.fulfill({ json: { data: [user] } }),
  );
  await page.route(`${backend}/admin/users/${user.id}/role`, (route) => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON()).toEqual({ role: 'teacher' });
    return route.fulfill({ json: { data: { ...user, role: 'teacher' } } });
  });

  await page.goto('/admin/users');
  const role = page.getByRole('combobox', { name: `บทบาทของ ${user.email}` });
  await expect(role).toHaveValue('student');
  await role.selectOption('teacher');
  await expect(page.getByRole('status')).toContainText(`เปลี่ยนบทบาทของ ${user.fullName} แล้ว`);
  await expect(role).toHaveValue('teacher');
});

test('teacher cannot open the admin user page', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.goto('/admin/users');
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('combobox', { name: /บทบาทของ/ })).toHaveCount(0);
});

test('OAuth denial returns to login with a retry message', async ({ page }) => {
  await page.goto('/auth/callback?error=access_denied');
  await expect(page).toHaveURL(/\/login\?error=/);
  await expect(page.getByText('เข้าสู่ระบบไม่สำเร็จ ลองใหม่')).toBeVisible();
  await expect(page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeEnabled();
});

test('teacher can retry loading leave requests after a network failure', async ({ context, page }) => {
  await setSession(context, 'teacher');
  const url = `${backend}/leave-requests/review`;
  await page.route(url, (route) => route.abort('connectionreset'));
  await page.goto('/leave/review');
  await expect(page.getByRole('alert').filter({ hasText: 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่' })).toBeVisible();
  await page.route(url, (route) => route.fulfill({ json: { data: [] } }));
  await page.getByRole('button', { name: 'ลองใหม่', exact: true }).click();
  await expect(page.getByText('ไม่มีคำขอลา')).toBeVisible();
  await expect(page.getByText('ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่')).toHaveCount(0);
});

test('attendance refreshes when a change conflicts with a new pending review', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const url = `${backend}/sessions/session-1/attendance`;
  const message = 'รายการนี้รอตรวจ ตรวจผลก่อนแก้สถานะ';
  let current = attendance;
  await page.route(url, (route) => route.fulfill({ json: { data: current } }));
  await page.route(`${url}/${student.studentCode}`, (route) => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON()).toEqual({ status: 'late' });
    current = { ...attendance, rows: [{ ...attendanceRow, status: 'pending' }] };
    return route.fulfill({ status: 409, json: { error: { code: 'PENDING_REVIEW', message } } });
  });

  await page.goto(`/courses/${course.id}/checkin/session-1`);
  await page.getByRole('combobox').selectOption('late');
  await expect(page.getByText(message)).toBeVisible();
  await expect(page.getByText(/มา 0 · สาย 0 · ขาด 0 · ลา 0 · รอตรวจ 1/)).toBeVisible();
  await expect(page.getByRole('combobox')).toHaveCount(0);
});

test('report export shows the server failure and allows another attempt', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockExport(page);
  await page.route(`${exportPath}/pdf?*`, (route) => route.fulfill({ body: '%PDF-1.4\n', contentType: 'application/pdf' }));
  await page.route(`${exportPath}/pdf?*`, (route) => route.fulfill({ status: 500 }), { times: 1 });

  await page.goto(`/courses/${course.id}/reports/export`);
  await page.getByRole('button', { name: /^PDF/ }).click();
  const exportPdf = page.getByRole('button', { name: 'ดาวน์โหลด PDF' });
  await exportPdf.click();
  await expect(page.getByRole('alert').filter({ hasText: 'ดาวน์โหลดไฟล์ไม่สำเร็จ' })).toBeVisible();
  await expect(exportPdf).toBeEnabled();
  const [download] = await Promise.all([page.waitForEvent('download'), exportPdf.click()]);
  expect(await readFile(await download.path(), 'utf8')).toBe('%PDF-1.4\n');
});

const accessRoutes = [
  { path: '/courses', endpoint: '/courses', marker: 'ยังไม่มีวิชา', roles: ['teacher', 'admin'] },
  { path: '/leave/review', endpoint: '/leave-requests/review', marker: 'ไม่มีคำขอลา', roles: ['teacher'] },
  { path: '/admin/users', endpoint: '/admin/users', marker: 'ยังไม่มีผู้ใช้', roles: ['admin'] },
];

for (const role of ['guest', 'student', 'teacher', 'admin'] as const) {
  for (const { path, endpoint, marker, roles } of accessRoutes) {
    test(`role access: ${role} opens ${path} directly`, async ({ context, page }) => {
      if (role !== 'guest') await setSession(context, role);
      const url = backend + endpoint;
      let calls = 0;
      await page.route(url, (route) => {
        calls += 1;
        return route.fulfill({ json: { data: [] } });
      });

      if (roles.includes(role)) {
        const adminCourses = role === 'admin' && path === '/courses';
        if (adminCourses) {
          await page.route(backend + '/admin/users', (route) => route.fulfill({ json: { data: [] } }));
        }
        await Promise.all([page.waitForResponse(url), page.goto(path)]);
        await expect(page).toHaveURL(new RegExp(`${adminCourses ? '/admin/courses' : path}$`));
        await expect(page.getByText(adminCourses ? 'ยังไม่มีรายวิชา' : marker, { exact: true })).toBeVisible();
      } else {
        await page.goto(path);
        const destination = role === 'guest' ? /\/login$/ : role === 'student' ? /\/login\?error=/ : role === 'admin' ? '/admin' : '/';
        await expect(page).toHaveURL(destination);
        expect(calls).toBe(0);
      }
    });
  }
}

test('account outside the university domain is redirected with the API rejection', async ({ context, page }) => {
  await setSession(context, 'wrong-domain');
  await page.goto('/courses');
  await expect(page).toHaveURL(/\/login\?error=/);
  await expect(page.getByText('ใช้บัญชีมหาวิทยาลัย', { exact: true })).toBeVisible();
});

test('an existing session revoked by the API cannot open admin pages', async ({ context, page }) => {
  await setSession(context, 'revoked');
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeVisible();
});

test('an expired admin session with a rejected refresh returns to login', async ({ context, page }) => {
  await setSession(context, 'admin', -60);
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeVisible();
});

test('a teacher cannot load a different teacher’s course when the API returns 404', async ({ context, page }) => {
  await setSession(context, 'teacher');
  const message = 'ไม่พบรายวิชา';
  await page.route(`${backend}/courses/other-course`, (route) =>
    route.fulfill({ status: 404, json: { error: { code: 'COURSE_NOT_FOUND', message } } }),
  );
  await page.route(`${backend}/courses/other-course/students`, (route) =>
    route.fulfill({ status: 404, json: { error: { code: 'COURSE_NOT_FOUND', message } } }),
  );

  await page.goto('/courses/other-course/students');
  await expect(page.getByText(message, { exact: true }).first()).toBeVisible();
  await expect(page.getByText(student.fullName, { exact: true })).toHaveCount(0);
});

test('teacher reviews OCR on the courses page, then edits an imported course', async ({ page, context }) => {
  await setSession(context, 'teacher');
  const row = { courseCode: 'CS101', courseName: 'ชื่อจากไฟล์', section: '001', teacherName: '', weekday: 1, startTime: '09:00', endTime: '10:30', roomName: '101' };
  const imported = { ...course, section: '001' };
  await page.route(backend + '/rooms', route => route.fulfill({ json: { data: [{ id: 'room', name: '101' }] } }));
  await page.route(backend + '/teacher/timetable', route => route.fulfill({ json: { data: [row] } }));
  await page.route(backend + '/teacher/timetable/preview', route => route.fulfill({ json: { data: { rows: [row], warnings: [] } } }));
  await page.route(backend + '/teacher/timetable/import', route => {
    expect(route.request().postDataJSON().rows).toEqual([{ ...row, courseName: course.name }]);
    return route.fulfill({ json: { data: { results: [{ index: 0, status: 'imported', message: 'สร้างวิชาแล้ว' }], joined: 12 } } });
  });
  await page.route(backend + '/courses', route => route.fulfill({ json: { data: [imported] } }));
  await page.route(backend + '/courses/' + course.id, route => {
    expect(route.request().method()).toBe('PATCH');
    imported.name = route.request().postDataJSON().name;
    return route.fulfill({ json: { data: imported } });
  });
  await page.goto('/courses');
  await page.getByRole('button', { name: 'อัปโหลดตารางเรียน' }).click();
  await page.getByLabel('ไฟล์ตารางเรียน').setInputFiles({ name: 'test.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-test') });
  await expect(page.getByRole('img', { name: 'ภาพตัวอย่างก่อนบันทึก' })).toBeVisible();
  await page.getByLabel('ชื่อวิชา').fill(course.name);
  await page.getByRole('button', { name: 'ยืนยันสร้างวิชาและบันทึกคาบ' }).click();
  await expect(page.getByText('สร้างวิชาแล้ว', { exact: true })).toBeVisible();
  await expect(page.getByText('เพิ่มนักศึกษาที่ตารางเรียนตรงกันให้แล้ว 12 คน')).toBeVisible();
  await page.getByRole('link', { name: 'ดูรายวิชาของฉัน' }).click();
  await page.getByRole('button', { name: 'แก้ไขวิชา CS101' }).click();
  await page.getByRole('textbox', { name: 'ชื่อวิชา', exact: true }).fill('ชื่อใหม่');
  await page.getByRole('button', { name: 'บันทึกการแก้ไข' }).click();
  await expect(page.getByRole('heading', { name: 'ชื่อใหม่' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'สร้างวิชา', exact: true })).toBeVisible();
});

test('an unknown link says so in the chosen language and leads home', async ({ page, context }) => {
  await setSession(context, 'teacher');
  await page.goto('/nope');
  await expect(page.getByRole('heading', { name: 'ไม่พบหน้านี้' })).toBeVisible();
  await page.getByRole('link', { name: 'กลับหน้าแรก' }).click();
  await expect(page).toHaveURL(/3210\/$/);
});

test('the home page shows and downloads one teaching timetable for every course', async ({ page, context }) => {
  await setSession(context, 'teacher');
  const courses = [course, { ...course, id: 'course-2', code: 'CS202', name: 'อีกวิชา', section: '002' }];
  const slot = (id: string, weekday: number, startTime: string, endTime: string, roomName: string) => ({ id, weekday, startTime, endTime, roomName, roomId: 'r', courseId: 'x' });
  let broken = false;
  await page.route(`${backend}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/courses') return route.fulfill({ json: { data: courses } });
    if (path === '/courses/course-1/schedules') return route.fulfill({ json: { data: [slot('s1', 3, '09:00', '12:00', '51103')] } });
    if (path === '/courses/course-2/schedules') return broken ? route.fulfill({ status: 500, json: { error: { code: 'X', message: 'x' } } }) : route.fulfill({ json: { data: [slot('s2', 6, '18:00', '21:00', '593')] } });
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto('/');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'ดาวน์โหลดรูป' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('ตารางสอน.png');
  const png = await readFile(await download.path());
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.readUInt32BE(16)).toBeGreaterThan(3600);
  // เปิดเต็มจอแล้วเห็นครบทุกวิชาทั้งสัปดาห์โดยไม่ต้องเลื่อน
  await page.getByRole('button', { name: 'ดูเต็มจอ' }).click();
  const viewer = page.getByRole('dialog');
  const box = viewer.getByRole('region');
  const picture = viewer.getByRole('img');
  await expect(picture).toBeVisible();
  const xml = decodeURIComponent(await picture.getAttribute('src') ?? '');
  for (const text of ['CS101', '51103', '09:00 – 12:00', 'CS202', 'อีกวิชา', '18:00 – 21:00']) expect(xml).toContain(text);
  const overflow = () => box.evaluate((el) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
  expect(await overflow()).toBe(false);
  await expect(viewer.getByRole('button', { name: 'ย่อรูป' })).toBeDisabled();
  const small = (await picture.boundingBox())!.width;
  await viewer.getByRole('button', { name: 'ขยายรูป' }).click();
  await expect.poll(async () => (await picture.boundingBox())!.width).toBeGreaterThan(small * 1.2);
  expect(await overflow()).toBe(true);
  const area = (await box.boundingBox())!;
  const before = await box.evaluate((el) => el.scrollLeft);
  await page.mouse.move(area.x + 400, area.y + 200);
  await page.mouse.down();
  await page.mouse.move(area.x + 340, area.y + 200);
  await page.mouse.up();
  expect(await box.evaluate((el) => el.scrollLeft)).toBe(before + 60);
  await viewer.getByRole('button', { name: 'พอดีจอ' }).click();
  await expect.poll(overflow).toBe(false);
  await expect(viewer.getByRole('button', { name: 'ดาวน์โหลดรูป' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  // ปิดแบบไหนก็อยู่หน้าเดิม รวมทั้งกดย้อนกลับของเบราว์เซอร์
  const steps = await page.evaluate(() => window.history.length);
  for (const close of [
    () => page.goBack(),
    () => page.getByRole('dialog').getByRole('button', { name: 'ปิด', exact: true }).dblclick(),
  ]) {
    await page.getByRole('button', { name: 'ดูเต็มจอ' }).click();
    await expect(viewer.getByRole('img')).toBeVisible();
    await close();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(page).toHaveURL(/3210\/$/);
  }
  expect(await page.evaluate(() => window.history.length)).toBe(steps);
  // วิชาหนึ่งโหลดไม่ได้ ไม่ให้ตารางที่ขาดวิชาไป
  broken = true;
  await page.getByRole('button', { name: 'ดูเต็มจอ' }).click();
  await expect(page.getByText('โหลดตารางไม่สำเร็จ ลองอีกครั้ง')).toBeVisible();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  // หน้ารายวิชาไม่มีภาพตารางแยกแล้ว
  await page.goto('/courses/course-1/schedule');
  await expect(page.getByText('ทุกวันพุธ')).toBeVisible();
  await expect(page.getByRole('button', { name: 'ดาวน์โหลดรูป' })).toHaveCount(0);
});

test('the home timetable places classes by hour, gives neighbours different colours and opens the course', async ({ page, context }) => {
  await setSession(context, 'teacher');
  // พฤหัสบดี 17 ธ.ค. 2026 เวลา 10:30
  await page.clock.install({ time: new Date('2026-12-17T03:30:00Z') });
  const courses = [course, { ...course, id: 'course-2', code: 'CS202', name: 'อีกวิชา' }];
  const at = (id: string, courseId: string, onDate: string, start: string, end: string, status: string, more = {}) => ({
    id, courseId, scheduleId: null, kind: 'class', title: null, onDate, roomId: 'r1', roomName: '593', status, cancelled: false,
    startsAt: `${onDate}T${start}:00+07:00`, endsAt: `${onDate}T${end}:00+07:00`, ...more,
  });
  const sessions = [
    at('mon', 'course-1', '2026-12-14', '09:00', '12:00', 'ended', { cancelled: true }),
    at('now', 'course-1', '2026-12-17', '10:00', '12:00', 'live'),
    at('later', 'course-2', '2026-12-17', '13:00', '16:00', 'upcoming'),
    at('sat', 'course-2', '2026-12-19', '18:00', '21:00', 'upcoming'),
  ];
  await page.route(`${backend}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/me') return route.continue();
    if (path === '/courses') return route.fulfill({ json: { data: courses } });
    const of = /^\/courses\/([^/]+)\/sessions$/.exec(path)?.[1];
    if (of) return route.fulfill({ json: { data: sessions.filter((item) => item.courseId === of) } });
    const one = courses.find((item) => path === `/courses/${item.id}`);
    if (one) return route.fulfill({ json: { data: one } });
    if (path.endsWith('/attendance')) {
      const session = sessions.find((item) => path.includes(`/${item.id}/`))!;
      return route.fulfill({ json: { data: { session: { ...session, recorded: true, outOfRoomLimitMin: 15 }, rows: [], unknown: [], tripReviews: [], unknownTrips: [] } } });
    }
    if (path.endsWith('/recording')) return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'ไม่พบ' } } });
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto('/');
  const block = (name: RegExp) => page.locator('.cp-block').filter({ hasText: name });
  const now = page.getByRole('link', { name: /CS101.*10:00–12:00/ });
  const later = page.getByRole('link', { name: /CS202.*13:00–16:00/ });
  // ไม่มีปุ่มเลือกวันหรือเลือกคาบ
  await expect(page.locator('main').getByRole('button')).toHaveText(['ดูเต็มจอ', 'ดาวน์โหลดรูป']);
  await expect(now).toHaveAttribute('data-state', 'live');
  await expect(block(/09:00–12:00/)).toHaveAttribute('data-state', 'cancelled');
  await expect(page.getByRole('heading', { name: 'เสาร์', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'อาทิตย์', exact: true })).toBeVisible();
  await expect(page.locator('.cp-week-hours')).toContainText('08:00 – 09:00');
  const [a, b] = [(await now.boundingBox())!, (await later.boundingBox())!];
  expect((b.x - a.x) / (b.width + 5)).toBeCloseTo(1, 1);

  // กดวิชาเข้ารายละเอียด เปลี่ยนแท็บและรีเฟรชแล้วปุ่มกลับยังพากลับหน้าแรก
  await later.click();
  await expect(page).toHaveURL('/courses/course-2/checkin/later');
  const home = page.locator('main').getByRole('link', { name: 'หน้าหลัก', exact: true });
  await page.getByRole('navigation', { name: 'เมนูรายวิชา' }).getByRole('link', { name: 'นักศึกษา' }).click();
  await expect(page).toHaveURL('/courses/course-2/students');
  await page.reload();
  await home.click();
  await expect(page).toHaveURL('/');
  await expect(now).toBeVisible();
  // เข้ากล้องจากหน้าแรกก็กลับหน้าแรก
  await page.getByRole('link', { name: 'ดูกล้อง', exact: true }).click();
  await expect(page).toHaveURL('/live/now');
  await home.click();
  await expect(page).toHaveURL('/');
  // เข้าจากหน้ารายวิชา กลับไปหน้ารายวิชา
  await page.getByRole('link', { name: 'รายวิชา', exact: true }).first().click();
  await expect(page).toHaveURL('/courses');
  await page.locator('main a[href="/courses/course-1/students"]').click();
  await expect(page).toHaveURL('/courses/course-1/students');
  await page.locator('main').getByRole('link', { name: 'รายวิชา', exact: true }).click();
  await expect(page).toHaveURL('/courses');
  await page.goto('/');
  await expect(later).toBeVisible();

  // คาบที่อยู่ติดกันสีไม่ซ้ำกัน และรีเฟรชแล้วได้สีใหม่
  const colours = () => page.locator('.cp-block[data-state=next]').evaluateAll((all) => all.map((el) => getComputedStyle(el).backgroundColor));
  const before = await colours();
  expect(before).toHaveLength(2);
  expect(before[0]).not.toBe(before[1]);
  await page.reload();
  await expect(later).toBeVisible();
  const after = await colours();
  expect(after[0]).not.toBe(before[0]);
  expect(after[1]).not.toBe(before[1]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.cp-week-hours')).toBeHidden();
  const [first, second] = [(await now.boundingBox())!, (await later.boundingBox())!];
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
  expect(second.x).toBe(first.x);
});

test('admin previews the room workbook and skips existing rooms', async ({ page, context }) => {
  const file = 'e2e/fixtures/rooms.xlsx';
  await setSession(context, 'admin');
  let calls = 0;
  await page.route(backend + '/admin/rooms', route => route.fulfill({ json: { data: [{ id: '1', name: '141' }] } }));
  await page.route(backend + '/admin/rooms/import', route => {
    calls++;
    const names: string[] = route.request().postDataJSON().names;
    expect(names).toEqual(['213A', '213B', '1A', '1B', '1C', '3102']);
    return route.fulfill({ json: { data: { added: names.map(name => ({ id: name, name })), skipped: 0 } } });
  });
  await page.goto('/admin/rooms');
  await page.getByRole('button', { name: 'นำเข้า Excel' }).click();
  const input = page.getByLabel('ไฟล์เลขห้อง');
  await input.setInputFiles(file);
  const save = page.getByRole('button', { name: 'ยืนยันเพิ่ม 6 ห้อง' });
  await expect(save).toBeVisible();
  expect(calls).toBe(0);
  await save.click();
  await expect(page.getByText('เพิ่มแล้ว 6 ห้อง · ข้าม 2 รายการ')).toBeVisible();
  await input.setInputFiles(file);
  await expect(page.getByRole('button', { name: 'ยืนยันเพิ่ม 0 ห้อง' })).toBeDisabled();
  expect(calls).toBe(1);
});

test('admin browses building floors and searches for lettered rooms', async ({ page, context }) => {
  await setSession(context, 'admin');
  await page.route(backend + '/admin/rooms', route => route.fulfill({ json: { data:
    ['141', '3102', '351', '213A', '1C'].map(name => ({ id: name, name })) } }));
  await page.goto('/admin/rooms');
  await page.locator('summary').filter({ hasText: 'ตึก 3' }).click();
  await page.locator('summary').filter({ hasText: 'ชั้น 10' }).click();
  await expect(page.getByText('3102', { exact: true })).toBeVisible();
  await page.getByRole('searchbox').fill('213a');
  await expect(page.getByText('ลำดับ 3A')).toBeVisible();
  await expect(page.getByText('3102', { exact: true })).toHaveCount(0);
});

test('English shows the academic year like its other dates and Chinese dates fit a phone', async ({ page, context }) => {
  await setSession(context, 'admin');
  const cookie = (value: string) => context.addCookies([{ name: 'classping-lang', value, domain: '127.0.0.1', path: '/' }]);
  await page.route(`${backend}/admin/**`, (route) => route.fulfill({ json: { data: [] } }));
  // ไม่มีผู้ใช้เลยจะไม่มีตัวเลือกปี
  await page.route(`${backend}/admin/users`, (route) => route.fulfill({ json: { data: [{ id: 'u1', email: 'teacher@example.test', fullName: 'อาจารย์', role: 'teacher', studentId: null, hasFace: false }] } }));
  await cookie('en');
  await page.goto('/admin/users');
  await expect(page.getByLabel('Academic year').locator('option:checked')).toHaveText('Academic year 2026');
  await cookie('zh');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/video-views');
  const fields = page.locator('.cp-field');
  await expect(fields).toHaveCount(2);
  for (const field of await fields.all()) {
    await expect(field).toBeVisible();
    const gap = await field.evaluate((el) => el.parentElement!.querySelector(':scope > svg')!.getBoundingClientRect().left - el.querySelector('span')!.getBoundingClientRect().right);
    expect(gap).toBeGreaterThan(0);
  }
});

test('admin filters academic year and staff groups', async ({ page, context }) => {
  await setSession(context, 'admin');
  const users = ['student', 'teacher', 'admin'].map((role, i) => ({
    role, id: role, email: role + '@example.test', fullName: role, studentId: i ? null : '66112126', hasFace: false,
  }));
  await page.route(backend + '/admin/users', route => route.fulfill({ json: { data: users } }));
  await page.goto('/admin/users');
  await page.getByLabel('ปีการศึกษา').selectOption('2569');
  await expect(page.getByText(/นักศึกษา · ชั้นปีที่ 4/)).toBeVisible();
  await page.getByLabel('ปีการศึกษา').selectOption('2568');
  await expect(page.getByText(/นักศึกษา · ชั้นปีที่ 3/)).toBeVisible();
  await page.getByRole('button', { name: /อาจารย์ 1/ }).click();
  await expect(page.getByText('teacher@example.test', { exact: true })).toBeVisible();
  await expect(page.getByText('66112126')).toHaveCount(0);
  await page.getByRole('button', { name: /ผู้ดูแล 1/ }).click();
  await expect(page.getByText('admin@example.test', { exact: true }).first()).toBeVisible();
});

const liveSession = {
  id: 'session-1', kind: 'class', title: null, courseCode: 'CS101', courseName: 'วิชาทดสอบชื่อยาวสำหรับจอมือถือ',
  roomName: '593', startsAt, endsAt, status: 'live', cameraOpen: true, hasCamera: true, hasDoorCamera: false, canDownload: false,
};
// เข้าหน้าใบลาแล้วยังไม่เปิดใบไหน อาจารย์ต้องกดเลือกเอง
const openLeave = (page: Page, name: string) => page.getByRole('region', { name: 'รายการใบลา' }).getByRole('button', { name }).click();
const camera = '00000000-0000-4000-8000-000000000001';
for (const [account, paths] of [
  ['teacher', ['/courses', '/courses/course-1/checkin', '/courses/course-1/checkin/session-1', '/courses/course-1/students', '/courses/course-1/schedule', '/courses/course-1/exams', '/courses/course-1/rules', '/courses/course-1/reports', '/live', '/live/session-1']],
  ['admin', ['/admin', '/admin/users', '/admin/courses', '/admin/rooms', '/admin/cameras', `/admin/cameras/${camera}/zones`, '/admin/video-views']],
] as const) for (const path of paths) {
  test(`server down: ${path} says it once and can be retried`, async ({ context, page }) => {
    await setSession(context, account);
    const asked: string[] = [];
    await page.route((url) => url.origin === backend && url.pathname !== '/me' && !url.pathname.startsWith('/auth/'), (route) => {
      if (route.request().method() !== 'OPTIONS') asked.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 503, json: { error: { code: 'DB_DOWN', message: 'ระบบขัดข้อง' } } });
    });
    await page.goto(path);
    const alert = page.locator('main').getByRole('alert');
    await expect(alert).toContainText('ระบบขัดข้อง');
    await expect(alert).toHaveCount(1);
    const before = [...new Set(asked)];
    asked.length = 0;
    await page.locator('main').getByRole('button', { name: 'ลองใหม่', exact: true }).click();
    await expect.poll(() => before.filter((item) => !path.endsWith('/reports') && !asked.includes(item))).toEqual([]);
    expect(asked.length).toBeGreaterThan(0);
  });
}

test('course pages recover after the server comes back', async ({ context, page }) => {
  await setSession(context, 'teacher');
  let down = true;
  const answer = (data: unknown) => (route: Route) => down
    ? route.fulfill({ status: 503, json: { error: { code: 'DB_DOWN', message: 'ระบบขัดข้อง' } } })
    : route.fulfill({ json: { data } });
  await page.route(`${backend}/courses/${course.id}`, answer(course));
  await page.route(`${backend}/courses/${course.id}/rules`, answer({ lateAfterMin: 15, absentAfterMin: 30, outOfRoomLimitMin: 15, maxMissed: null }));
  await page.goto(`/courses/${course.id}/rules`);
  await expect(page.getByRole('heading', { level: 1, name: 'รายวิชา' })).toBeVisible();
  down = false;
  await page.getByRole('button', { name: 'ลองใหม่', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: course.name })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'เกณฑ์เช็กชื่อ' })).toBeVisible();
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
});

test('home retries every part that failed with one press', async ({ context, page }) => {
  await setSession(context, 'teacher');
  let down = true;
  await page.route((url) => url.origin === backend && url.pathname !== '/me' && !url.pathname.startsWith('/auth/'), (route) => down
    ? route.fulfill({ status: 503, json: { error: { code: 'DB_DOWN', message: 'ระบบขัดข้อง' } } })
    : route.fulfill({ json: { data: [] } }));
  await page.goto('/');
  await expect(page.getByText('โหลดข้อมูลไม่สำเร็จ').first()).toBeVisible();
  down = false;
  await page.getByRole('button', { name: 'ลองใหม่', exact: true }).first().click();
  await expect(page.getByText('โหลดข้อมูลไม่สำเร็จ')).toHaveCount(0);
});

const leaveRequest = {
  id: 'leave-1', sessionId: 'session-1',
  session: { ...liveSession, courseId: 'course-1', section: null, onDate: '2026-12-11', cancelled: false },
  student: { id: 'student-1', studentId: '66000001', fullName: 'นักศึกษาทดสอบ' },
  reason: 'ป่วย', status: 'pending', reviewNote: null, ocrText: '', ocrStatus: 'completed',
  createdAt: startsAt, attachments: [],
};

test('error page retry loads the page again once the API is back', async ({ context, page, request }) => {
  await setSession(context, 'outage');
  await request.get(`${backend}/__outage/on`);
  await page.goto('/documents');
  await expect(page.getByRole('heading', { name: 'โหลดหน้าไม่สำเร็จ' })).toBeVisible();
  await request.get(`${backend}/__outage/off`);
  await page.getByRole('button', { name: 'ลองใหม่' }).click();
  await expect(page.getByRole('heading', { name: 'เอกสาร' })).toBeVisible();
});

test('home links to the chosen leave request', async ({ context, page }) => {
  await setSession(context, 'teacher');
  const requests = Array.from({ length: 6 }, (_, i) => ({ ...leaveRequest, id: `leave-${i}` }));
  await page.route(`${backend}/leave-requests/review`, (route) => route.fulfill({ json: { data: requests } }));
  await page.goto('/leave/review#request-leave-5');
  await expect(page.locator('#request-leave-5')).toBeInViewport();
  await expect(page.locator('#request-leave-5').getByRole('button')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: leaveRequest.student.fullName })).toBeVisible();
});

test('leave review opens nothing until the teacher picks a request', async ({ context, page }) => {
  await setSession(context, 'teacher');
  const second = { ...leaveRequest, id: 'leave-2', student: { id: 'student-2', studentId: '66000002', fullName: 'คนที่สอง' } };
  const done = { ...leaveRequest, id: 'leave-3', status: 'rejected', student: { id: 'student-3', studentId: '66000003', fullName: 'คนที่สาม' } };
  await page.route(`${backend}/leave-requests/review`, (route) => route.fulfill({ json: { data: [leaveRequest, second, done] } }));
  await page.route(`${backend}/leave-requests/pending`, (route) => route.fulfill({ json: { data: [leaveRequest, second] } }));
  await page.goto('/leave/review');
  const list = page.getByRole('region', { name: 'รายการใบลา' });
  const hint = page.getByText('เลือกใบลาเพื่อดูรายละเอียด');
  const open = page.locator('#leave-detail-title');
  const pressed = list.locator('[aria-pressed="true"]');
  await expect(list.getByRole('button')).toHaveCount(2);
  await expect(hint).toBeVisible();
  await expect(open).toHaveCount(0);
  await expect(pressed).toHaveCount(0);

  await openLeave(page, 'คนที่สอง');
  await expect(open).toHaveText('คนที่สอง');
  await expect(pressed).toHaveCount(1);
  await expect(hint).toHaveCount(0);

  // เปลี่ยนแท็บแล้วเริ่มเลือกใหม่ ไม่เปิดใบแรกของแท็บนั้นให้
  await page.getByRole('button', { name: /^ตรวจแล้ว/ }).click();
  await expect(list.getByText('คนที่สาม')).toBeVisible();
  await expect(open).toHaveCount(0);
  await expect(hint).toBeVisible();

  // ออกแล้วกลับเข้ามาใหม่ก็ยังไม่เปิดใบไหน
  await openLeave(page, 'คนที่สาม');
  await expect(open).toHaveText('คนที่สาม');
  await page.getByRole('link', { name: /กล้อง/ }).first().click();
  await expect(page).toHaveURL('/live');
  await page.getByRole('link', { name: /ใบลา/ }).first().click();
  await expect(list.getByRole('button')).toHaveCount(2);
  await expect(open).toHaveCount(0);

  // ค้นหาไม่เจอ ไม่ชวนให้เลือก
  await page.getByRole('searchbox').fill('ไม่มีชื่อนี้');
  await expect(list.getByText('ไม่พบ')).toBeVisible();
  await expect(hint).toHaveCount(0);
});

test('a leave request chosen on the home page opens right away', async ({ context, page }) => {
  await setSession(context, 'teacher');
  for (const path of ['/courses', '/live/sessions?*']) await page.route(`${backend}${path}`, (route) => route.fulfill({ json: { data: [] } }));
  const requests = [leaveRequest, { ...leaveRequest, id: 'leave-2', student: { id: 'student-2', studentId: '66000002', fullName: 'คนที่สอง' } }];
  let slow = false;
  await page.route(`${backend}/leave-requests/pending`, (route) => route.fulfill({ json: { data: requests } }));
  await page.route(`${backend}/leave-requests/review`, async (route) => {
    if (slow) return; // ค้างไว้ ต้องเปิดได้จากรายการที่จำไว้
    await route.fulfill({ json: { data: requests } });
  });
  await page.clock.install();
  await page.goto('/leave/review');
  await openLeave(page, leaveRequest.student.fullName);
  await expect(page.locator('#leave-detail-title')).toHaveText(leaveRequest.student.fullName);
  await page.getByRole('link', { name: 'วันนี้', exact: true }).first().click();
  await expect(page).toHaveURL('/');
  slow = true;
  await page.clock.fastForward(31_000);
  await page.getByRole('main').getByRole('link', { name: /คนที่สอง/ }).click();
  await expect(page).toHaveURL('/leave/review#request-leave-2');
  await expect(page.locator('#leave-detail-title')).toHaveText('คนที่สอง');
});

test('leave review warns about a wrong document but can still approve', async ({ context, page }) => {
  await setSession(context, 'teacher');
  const warning = 'เอกสารนี้ไม่เหมือนใบรับรองแพทย์หรือใบลา';
  await page.route(`${backend}/leave-requests/review`, (route) =>
    route.fulfill({ json: { data: [{ ...leaveRequest, warnings: [warning] }] } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/leave/review');
  await openLeave(page, leaveRequest.student.fullName);
  await expect(page.getByText(warning)).toBeVisible();
  await expect(page.getByRole('button', { name: 'อนุมัติ', exact: true })).toBeEnabled();
  await page.screenshot({ path: test.info().outputPath('leave-warning.png') });
});

test('approving leave after a check-in says so first and sends the confirmation', async ({ context, page }) => {
  await setSession(context, 'teacher');
  const checkIn = { status: 'present', firstSeenAt: '2026-12-11T02:03:00.000Z' };
  const sent: unknown[] = [];
  let known = false;
  await page.route(`${backend}/leave-requests/review`, (route) => route.fulfill({ json: { data: [{ ...leaveRequest, checkIn: known ? checkIn : null }] } }));
  await page.route(`${backend}/leave-requests/leave-1/review`, (route) => {
    sent.push(route.request().postDataJSON());
    if (known) return route.fulfill({ json: { data: { id: 'leave-1', status: 'approved' } } });
    known = true;
    return route.fulfill({ status: 409, json: { error: { code: 'ALREADY_CHECKED_IN', message: 'นักศึกษาเช็กชื่อคาบนี้แล้ว ตรวจก่อนอนุมัติ' } } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/leave/review');
  await openLeave(page, leaveRequest.student.fullName);
  // นักศึกษาเช็กชื่อหลังอาจารย์เปิดหน้านี้ กดแล้วต้องไม่เปลี่ยนผลทันที
  await page.getByRole('button', { name: 'อนุมัติ', exact: true }).click();
  await expect(page.getByText('เช็กชื่อแล้ว (มา 09:03) ถ้าอนุมัติจะเปลี่ยนเป็นลา แก้กลับไม่ได้')).toBeVisible();
  await expect(page.getByText('เช็กชื่อแล้ว', { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('leave-check-in.png') });
  await page.getByRole('button', { name: 'อนุมัติและเปลี่ยนผลเป็นลา' }).click();
  await expect.poll(() => sent).toEqual([{ decision: 'approved' }, { decision: 'approved', replaceCheckIn: true }]);
});

// PDF เล็กสุดที่มีสองหน้า หน้าละหนึ่งกรอบสีน้ำเงินเต็มหน้า
const twoPages = Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2/MediaBox[0 0 595 842]>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/Contents 5 0 R>>endobj
4 0 obj<</Type/Page/Parent 2 0 R/Contents 5 0 R>>endobj
5 0 obj<</Length 25>>stream
0 0 1 rg 0 0 595 842 re f
endstream endobj
trailer<</Size 6/Root 1 0 R>>`);

async function openEvidence(context: BrowserContext, page: Page, attachment: { fileName: string; mime: string }, send: (route: Route) => Promise<void>) {
  await setSession(context, 'teacher');
  const calls = { link: 0, file: 0 };
  await page.route(`${backend}/leave-requests/review`, (route) =>
    route.fulfill({ json: { data: [{ ...leaveRequest, attachments: [{ ...attachment, size: 1 }] }] } }));
  await page.route(`${backend}/leave-requests/leave-1/evidence`, (route) => { calls.link += 1; return route.fulfill({ json: { data: { url: `${backend}/evidence-file` } } }); });
  await page.route(`${backend}/evidence-file`, (route) => { calls.file += 1; return send(route); });
  await page.goto('/leave/review');
  await openLeave(page, leaveRequest.student.fullName);
  await page.getByRole('button', { name: 'เปิดไฟล์' }).click();
  return calls;
}

test('leave evidence photo opens in the page, zooms, downloads and is loaded once', async ({ context, page }) => {
  await page.goto('/login');
  const photo = await page.screenshot();
  const calls = await openEvidence(context, page, { fileName: 'ใบรับรองแพทย์.png', mime: 'image/png' }, (route) => route.fulfill({ body: photo, contentType: 'image/png' }));
  const viewer = page.getByRole('dialog', { name: 'หลักฐานการลาของ นักศึกษาทดสอบ' });
  const picture = viewer.getByRole('img');
  await expect(picture).toBeVisible();
  expect(context.pages()).toHaveLength(1);

  await expect(viewer.getByRole('button', { name: 'ย่อรูป' })).toBeDisabled();
  const small = (await picture.boundingBox())!.width;
  await viewer.getByRole('button', { name: 'ขยายรูป' }).click();
  await expect.poll(async () => (await picture.boundingBox())!.width).toBeGreaterThan(small * 1.2);

  const downloading = page.waitForEvent('download');
  await viewer.getByRole('link', { name: 'ดาวน์โหลด' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('ใบรับรองแพทย์.png');
  expect(await readFile(await download.path())).toEqual(photo);

  // ปิดแล้วใบลาที่เลือกยังเปิดอยู่ เปิดซ้ำไม่โหลดใหม่
  await page.keyboard.press('Escape');
  await expect(viewer).not.toBeVisible();
  await expect(page.getByRole('heading', { name: 'นักศึกษาทดสอบ' })).toBeVisible();
  await page.getByRole('button', { name: 'เปิดไฟล์' }).click();
  await expect(picture).toBeVisible();
  await page.goBack();
  await expect(viewer).not.toBeVisible();
  await expect(page).toHaveURL('/leave/review');
  await expect(page.getByRole('heading', { name: 'นักศึกษาทดสอบ' })).toBeVisible();
  expect(calls).toEqual({ link: 1, file: 1 });
});

test('leave evidence PDF opens in the page with every page and stays sharp when zoomed', async ({ context, page }) => {
  await openEvidence(context, page, { fileName: 'ใบลา.pdf', mime: 'application/pdf' }, (route) => route.fulfill({ body: twoPages, contentType: 'application/pdf' }));
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByText('2 หน้า')).toBeVisible();
  await expect(viewer.getByRole('img')).toHaveCount(2);
  const canvas = viewer.getByRole('img', { name: 'หน้า 1' }).locator('canvas');
  const middle = () => canvas.evaluate((el: HTMLCanvasElement) => [...el.getContext('2d')!.getImageData(el.width / 2, el.height / 2, 1, 1).data]);
  await expect.poll(middle).toEqual([0, 0, 255, 255]);
  const width = () => canvas.evaluate((el: HTMLCanvasElement) => el.width);
  const before = await width();
  await viewer.getByRole('button', { name: 'ขยายรูป' }).click();
  await expect.poll(width).toBeGreaterThan(before * 1.2);
  // พอดีจอคือเห็นครบหนึ่งหน้า
  await viewer.getByRole('button', { name: 'พอดีจอ' }).click();
  await expect.poll(async () => (await viewer.getByRole('img', { name: 'หน้า 1' }).boundingBox())!.height).toBeLessThan((await viewer.getByRole('region').boundingBox())!.height);
  expect(context.pages()).toHaveLength(1);
});

test('leave evidence that fails to load can be retried, and a broken file can still be downloaded', async ({ context, page }) => {
  let ok = false;
  await openEvidence(context, page, { fileName: 'เสีย.html', mime: 'application/pdf' }, (route) => (ok ? route.fulfill({ body: 'ไม่ใช่ PDF', contentType: 'application/pdf' }) : route.abort('connectionreset')));
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByRole('alert')).toHaveText('โหลดไฟล์ไม่ได้ ลองใหม่');
  await expect(viewer.getByRole('link', { name: 'ดาวน์โหลด' })).toHaveCount(0);
  ok = true;
  await viewer.getByRole('button', { name: 'ลองใหม่' }).click();
  await expect(viewer.getByRole('alert')).toHaveText('แสดงไฟล์นี้ไม่ได้ ดาวน์โหลดไปเปิดแทน');
  await expect(viewer.getByRole('link', { name: 'ดาวน์โหลด' })).toHaveAttribute('download', 'เสีย.pdf');
});

test('closing the evidence before it arrives stops the download', async ({ context, page }) => {
  let hold = true;
  const calls = await openEvidence(context, page, { fileName: 'ใบลา.pdf', mime: 'application/pdf' }, async (route) => { if (!hold) await route.fulfill({ body: twoPages, contentType: 'application/pdf' }); });
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByText('กำลังเปิดไฟล์...')).toBeAttached();
  await expect.poll(() => calls.file).toBe(1);
  const stopped = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/evidence-file'));
  await viewer.getByRole('button', { name: 'ปิด', exact: true }).click();
  await stopped;
  await expect(viewer).not.toBeVisible();
  hold = false;
  await page.getByRole('button', { name: 'เปิดไฟล์' }).click();
  await expect(viewer.getByRole('img')).toHaveCount(2);
});

test('leave review shows the latest status after a conflict', async ({ context, page }) => {
  await setSession(context, 'teacher');
  let reviewed = false;
  await page.route(`${backend}/leave-requests/review`, (route) =>
    route.fulfill({ json: { data: [{ ...leaveRequest, status: reviewed ? 'approved' : 'pending' }] } }));
  await page.route(`${backend}/leave-requests/leave-1/review`, (route) => {
    reviewed = true;
    return route.fulfill({ status: 409, json: { error: { code: 'LEAVE_REQUEST_NOT_PENDING', message: 'คำขอลานี้ถูกตรวจไปแล้ว' } } });
  });
  await page.goto('/leave/review');
  await openLeave(page, leaveRequest.student.fullName);
  await page.getByRole('button', { name: 'ไม่อนุมัติ' }).click();
  await expect(page.getByText('คำขอลานี้ถูกตรวจไปแล้ว')).toBeVisible();
  await expect(page.getByText('อนุมัติแล้ว', { exact: true })).toBeVisible();
});

test('deleting a course removes it and the next form starts empty', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.route(`${backend}/courses`, (route) => route.fulfill({ json: { data: [course] } }));
  await page.route(`${backend}/courses/course-1`, (route) => route.fulfill({ json: { data: null } }));
  await page.goto('/courses');
  await page.getByRole('button', { name: 'แก้ไขวิชา CS101' }).click();
  await expect(page.getByLabel('รหัสวิชา')).toHaveValue('CS101');
  await page.getByRole('button', { name: 'ยกเลิก' }).click();
  await page.getByRole('button', { name: 'ลบวิชา CS101' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'ลบวิชา' }).click();
  await expect(page.getByText('ยังไม่มีวิชา', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'สร้างวิชา', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'สร้างวิชา', exact: true })).toBeVisible();
  await expect(page.getByLabel('รหัสวิชา')).toHaveValue('');
});

test('live list shows the watch button when the camera opens', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.clock.install();
  let open = false;
  await page.route(`${backend}/live/sessions?*`, (route) =>
    route.fulfill({ json: { data: [{ ...liveSession, status: open ? 'live' : 'upcoming', cameraOpen: open }] } }));
  await page.goto('/live');
  await expect(page.getByText('ยังไม่เริ่ม')).toBeVisible();
  open = true;
  await page.clock.runFor(31_000);
  await expect(page.getByRole('link', { name: 'ดูสด' })).toBeVisible();
});

test('the camera page can jump to any past day, month and year from the calendar', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.clock.setFixedTime('2026-12-23T03:00:00Z');
  const asked: (string | null)[] = [];
  await page.route(`${backend}/live/sessions?*`, (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('date'));
    return route.fulfill({ json: { data: [] } });
  });
  await page.goto('/live');
  await expect(page.getByText('วันนี้ไม่มีคาบ')).toBeVisible();
  await page.getByRole('button', { name: 'วันที่ วันนี้ พุธ 23 ธ.ค.' }).click();
  await expect(page.getByRole('button', { name: '24 ธ.ค. 2569' })).toBeDisabled();
  await page.getByRole('button', { name: 'เดือนก่อน' }).click();
  await page.getByRole('button', { name: '10 พ.ย. 2569' }).click();
  await expect(page.getByRole('button', { name: 'วันที่ อังคาร 10 พ.ย.' })).toBeVisible();
  await page.getByRole('button', { name: 'วันถัดไป' }).click();
  await expect(page.getByRole('button', { name: 'วันที่ พุธ 11 พ.ย.' })).toBeVisible();
  // ข้ามไปปีก่อนโดยไม่ต้องกดทีละเดือน
  await page.getByRole('button', { name: 'วันที่ พุธ 11 พ.ย.' }).click();
  await page.getByRole('button', { name: 'พฤศจิกายน 2569' }).click();
  await page.getByRole('button', { name: '2569', exact: true }).click();
  await expect(page.getByRole('button', { name: '2570', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '2568', exact: true }).click();
  await page.getByRole('button', { name: 'กุมภาพันธ์', exact: true }).click();
  await page.getByRole('button', { name: '14 ก.พ. 2568' }).click();
  await expect(page.getByRole('button', { name: 'วันที่ ศุกร์ 14 ก.พ. 2568' })).toBeVisible();
  await expect.poll(() => asked).toEqual(['2026-12-23', '2026-11-10', '2026-11-11', '2025-02-14']);
});

test('live page connects by itself when the camera opens and clears a stale error', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.clock.install({ time: new Date('2026-12-11T01:50:00Z') });
  let open = false;
  let asked = 0;
  await page.route(`${backend}/sessions/session-1/recording**`, (route) =>
    route.request().url().includes('camera=') && !open
      ? route.abort('connectionrefused')
      : route.fulfill({ json: { data: { session: liveSession, segments: [], cameras: ['front'], expiresOn: null, canDownload: false } } }));
  await page.route(`${backend}/sessions/session-1/live?*`, (route) => {
    asked++;
    return open
      ? route.fulfill({ json: { data: { whepUrl: `${backend}/no-stream`, token: 't', expiresAt: endsAt, session: liveSession } } })
      : route.fulfill({ status: 409, json: { error: { code: 'NOT_LIVE', message: 'ตอนนี้กล้องของคาบนี้ไม่ได้เปิด' } } });
  });
  await page.goto('/live/session-1');
  await expect(page.getByText('ตอนนี้กล้องของคาบนี้ไม่ได้เปิด')).toBeVisible();
  await expect(page.getByText('ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่')).toBeVisible();
  const before = asked;
  open = true;
  await page.clock.runFor(31_000);
  await expect.poll(() => asked).toBeGreaterThan(before);
  await expect(page.getByText('ตอนนี้กล้องของคาบนี้ไม่ได้เปิด')).toHaveCount(0);
  await expect(page.getByText('ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่')).toHaveCount(0);
});

test('course names stay readable on a phone', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(`${backend}/courses`, (route) => route.fulfill({ json: { data: [course] } }));
  await page.route(`${backend}/live/sessions?*`, (route) =>
    route.fulfill({ json: { data: [{ ...liveSession, kind: 'exam', title: 'สอบกลางภาค' }] } }));
  await page.goto('/courses');
  expect((await page.getByRole('heading', { name: course.name }).boundingBox())!.width).toBeGreaterThan(150);
  await page.goto('/live');
  expect((await page.getByText(liveSession.courseName).boundingBox())!.width).toBeGreaterThan(150);
});

test('report totals line up on a phone', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCourse(page);
  await page.route(`${backend}/courses/${course.id}/reports/attendance*`, (route) => route.fulfill({ json: { data: emptyReport } }));
  await page.goto(`/courses/${course.id}/reports`);
  const totals = page.locator('section[aria-labelledby="report-title"] dl > div');
  await expect(totals).toHaveCount(7);
  await expect(totals.last()).toBeVisible();
  // อัตราเข้าเรียนอยู่บรรทัดแรก ที่เหลือแถวละสาม ไม่มีเส้นคั่นค้างหน้าแถว
  const boxes = await totals.evaluateAll((items) => items.map((item) => ({
    bottom: Math.round(item.getBoundingClientRect().bottom), line: getComputedStyle(item).borderLeftWidth,
  })));
  const rows = [...new Set(boxes.map((box) => box.bottom))];
  expect(rows.map((bottom) => boxes.filter((box) => box.bottom === bottom).length)).toEqual([1, 3, 3]);
  expect(boxes.map((box) => box.line)).toEqual(Array(7).fill('0px'));
});

test('student and user tables fit a phone without sideways scrolling', async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockCourse(page);
  await page.route(`${backend}/courses/${course.id}/students`, (route) =>
    route.fulfill({ json: { data: [{ ...student, hasLoggedIn: true, faceEnrolled: false, faceImageUrl: null }] } }));
  await page.route(`${backend}/admin/users`, (route) => route.fulfill({ json: { data: [{
    id: 'student-1', email: 'a.very.long.email.address@student.example.test', fullName: student.fullName,
    role: 'student', studentId: student.studentCode, hasFace: true,
  }] } }));
  const fits = async (...items: Locator[]) => {
    for (const item of items) {
      await expect(item).toBeVisible();
      const box = (await item.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
  };
  await setSession(context, 'teacher');
  await page.goto(`/courses/${course.id}/students`);
  await fits(page.getByText('ยังไม่ลงทะเบียนใบหน้า', { exact: true }), page.getByRole('button', { name: 'เอาออก' }));
  await setSession(context, 'admin');
  await page.goto('/admin/users');
  await fits(page.getByRole('combobox', { name: /^บทบาทของ/ }), page.getByText('ลงทะเบียนแล้ว', { exact: true }),
    page.getByRole('button', { name: 'รีเซ็ตใบหน้า' }), page.getByRole('button', { name: 'ถอนความยินยอม' }));
});

test('buttons at the end of a table row are not cut off at the edge', async ({ context, page }) => {
  await mockCourse(page);
  await page.route(`${backend}/courses/${course.id}/students`, (route) =>
    route.fulfill({ json: { data: [{ ...student, hasLoggedIn: true, faceEnrolled: false, faceImageUrl: null }] } }));
  await page.route(`${backend}/admin/users`, (route) => route.fulfill({ json: { data: [{
    id: 'student-1', email: 'student@example.test', fullName: student.fullName, role: 'student', studentId: student.studentCode, hasFace: true,
  }] } }));
  const inside = async (name: string) => {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    expect(await button.evaluate((element) => {
      const table = element.closest('table')!.parentElement!;
      return { cut: Math.max(0, Math.round(element.getBoundingClientRect().right - table.getBoundingClientRect().right)), scroll: table.scrollWidth - table.clientWidth };
    }), name).toEqual({ cut: 0, scroll: 0 });
  };
  await setSession(context, 'teacher');
  await page.goto(`/courses/${course.id}/students`);
  await inside('เอาออก');
  await setSession(context, 'admin');
  await page.goto('/admin/users');
  await inside('ถอนความยินยอม');
});

test('a long course code stays inside a short class and the tooltip tells only what is cut', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.clock.install({ time: new Date('2026-12-11T09:30:00+07:00') });
  const long = { ...course, code: 'EXAMPLE101', name: 'กฎหมายและจรรยาบรรณทางวิชาชีพเทคโนโลยีสารสนเทศ' };
  const at = (id: string, start: string, end: string, status: string) => ({
    ...liveSession, id, courseId: course.id, scheduleId: null, roomId: null, roomName: '51106', onDate: '2026-12-11', cancelled: false, status,
    startsAt: `2026-12-11T${start}:00+07:00`, endsAt: `2026-12-11T${end}:00+07:00`,
  });
  await page.route(`${backend}/courses`, (route) => route.fulfill({ json: { data: [long] } }));
  await page.route(`${backend}/courses/${course.id}/sessions?*`, (route) => route.fulfill({ json: { data: [at('past', '08:00', '09:00', 'ended'), at('mid', '13:00', '16:00', 'upcoming'), at('late', '20:50', '22:00', 'upcoming')] } }));
  for (const path of [`/courses/${course.id}/schedules`, `/courses/${course.id}/overrides?*`, '/live/sessions?*', '/leave-requests/pending']) {
    await page.route(backend + path, (route) => route.fulfill({ json: { data: [] } }));
  }
  await page.goto('/');
  await expect(page.locator('.cp-block')).toHaveCount(3);
  for (const width of [1440, 1280, 1100, 800, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const outside = await page.locator('.cp-block').evaluateAll((blocks) => blocks.flatMap((block) => {
      const box = block.getBoundingClientRect();
      return [...block.querySelectorAll('strong, em, .name, .time, .room')].map((part) => part.getBoundingClientRect())
        .filter((part) => part.width && (part.left < box.left || part.right > box.right || part.top < box.top || part.bottom > box.bottom));
    }));
    expect(outside, `${width}`).toEqual([]);
  }
  // จอมือถือช่องกว้างเต็มแถว ชื่อยาวต้องไม่ชิดขอบสี
  const gap = await page.locator('.cp-block').first().evaluate((block) => block.querySelector('span')!.getBoundingClientRect().left - block.getBoundingClientRect().left);
  expect(gap).toBeGreaterThanOrEqual(8);
  await page.setViewportSize({ width: 1440, height: 900 });
  const tip = page.locator('.cp-tip');
  await page.locator('.cp-block').nth(1).hover();
  await expect(tip).toHaveText(long.name);
  await page.locator('.cp-block').nth(0).hover();
  await expect(tip).toContainText('08:00–09:00');
  await expect(tip).not.toContainText('จบแล้ว');
});

test('the exam badge never covers the course code in a short class', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.clock.install({ time: new Date('2026-12-11T09:30:00+07:00') });
  const at = (hour: string) => `2026-12-11T${hour}:00+07:00`;
  const today = { ...liveSession, courseId: course.id, scheduleId: null, roomId: null, onDate: '2026-12-11', cancelled: false };
  const sessions = [
    { ...today, id: 'short', kind: 'exam', status: 'live', startsAt: at('09:00'), endsAt: at('10:00') },
    { ...today, id: 'wide', status: 'upcoming', startsAt: at('13:00'), endsAt: at('21:00') },
  ];
  await page.route(`${backend}/courses`, (route) => route.fulfill({ json: { data: [course] } }));
  await page.route(`${backend}/courses/${course.id}/sessions?*`, (route) => route.fulfill({ json: { data: sessions } }));
  for (const path of [`/courses/${course.id}/schedules`, `/courses/${course.id}/overrides?*`, '/live/sessions?*', '/leave-requests/pending']) {
    await page.route(backend + path, (route) => route.fulfill({ json: { data: [] } }));
  }
  await page.goto('/');
  const block = page.locator('.cp-block[data-state=live]');
  await expect(block).toBeVisible();
  const readable = () => block.evaluate((node) => {
    const outer = node.getBoundingClientRect();
    const [code, badge] = ['strong', 'em'].map((name) => node.querySelector(name)!.getBoundingClientRect());
    const inside = [code, badge].every((box) => box.width > 0 && box.left >= outer.left && box.right <= outer.right && box.top >= outer.top && box.bottom <= outer.bottom);
    return inside && (badge.left >= code.right || badge.top >= code.bottom - 1);
  });
  for (const width of [1440, 1100, 800, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await readable(), `${width}`).toBe(true);
  }
});

test('going back shows the last data at once, then the new data', async ({ context, page }) => {
  await setSession(context, 'teacher');
  let name = 'ชื่อเดิม';
  let calls = 0;
  let fail = false;
  let release = () => {};
  let gate: Promise<void> | null = null;
  await page.route(`${backend}/courses`, async (route) => {
    calls += 1;
    if (gate) await gate;
    if (fail) return route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'ระบบขัดข้อง' } } });
    return route.fulfill({ json: { data: [{ ...course, name }] } });
  });
  await page.clock.install();
  await page.goto('/courses');
  const main = page.getByRole('main');
  await expect(main.getByText('ชื่อเดิม')).toBeVisible();

  const leave = async () => {
    await page.getByRole('link', { name: /กล้อง/ }).first().click();
    await expect(page).toHaveURL('/live');
  };
  const back = async () => {
    await page.getByRole('link', { name: 'รายวิชา', exact: true }).first().click();
    await expect(page).toHaveURL('/courses');
  };

  // กลับมาทันที ไม่ถามเซิร์ฟเวอร์ซ้ำ
  const first = calls;
  await leave();
  await back();
  await expect(main.getByText('ชื่อเดิม')).toBeVisible();
  expect(calls).toBe(first);

  // นานกว่า 30 วินาที เห็นของเดิมระหว่างรอ แล้วเปลี่ยนเป็นของใหม่
  await leave();
  await page.clock.fastForward(31_000);
  name = 'ชื่อใหม่';
  gate = new Promise((resolve) => { release = resolve; });
  await back();
  await expect.poll(() => calls).toBe(first + 1);
  await expect(main.getByText('ชื่อเดิม')).toBeVisible();
  release();
  await expect(main.getByText('ชื่อใหม่')).toBeVisible();

  // โหลดใหม่ไม่ได้ บอกว่าพลาดแต่ข้อมูลยังอยู่
  gate = null;
  fail = true;
  await leave();
  await page.clock.fastForward(31_000);
  await back();
  await expect(main.getByRole('alert')).toContainText('ระบบขัดข้อง');
  await expect(main.getByText('ชื่อใหม่')).toBeVisible();
});

test('the menu stays narrow and opens over the page on hover or keyboard focus', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.route(`${backend}/courses`, (route) => route.fulfill({ json: { data: [course] } }));
  await page.route(`${backend}/leave-requests/pending`, (route) => route.fulfill({ json: { data: [leaveRequest] } }));
  await page.goto('/courses');
  const badge = page.getByLabel('รอตรวจ 1 ใบ');
  const link = page.getByRole('link', { name: 'รายวิชา', exact: true }).first();
  const right = async (locator: typeof link) => { const box = (await locator.boundingBox())!; return box.x + box.width; };
  await expect.poll(() => right(badge)).toBeLessThan(74);
  expect(await right(link)).toBeLessThan(74);
  const content = await page.locator('#main-content').boundingBox();

  await link.hover();
  await expect.poll(() => right(badge)).toBeGreaterThan(180);
  expect(await page.locator('#main-content').boundingBox()).toEqual(content);
  await page.mouse.move(800, 400);
  await expect.poll(() => right(badge)).toBeLessThan(74);

  await link.focus();
  await page.keyboard.press('Tab');
  await expect.poll(() => right(link)).toBeGreaterThan(180);
});

test('a refresh in the background does not overwrite rules being edited', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const rules = { lateAfterMin: 15, absentAfterMin: 60, outOfRoomLimitMin: 15, maxMissed: null };
  let saved: Record<string, number> | null = null;
  let release = () => {};
  let gate: Promise<void> | null = null;
  await page.route(`${backend}/courses/${course.id}/rules`, async (route) => {
    if (route.request().method() === 'PUT') { saved = route.request().postDataJSON(); return route.fulfill({ json: { data: saved } }); }
    if (gate) await gate;
    return route.fulfill({ json: { data: rules } });
  });
  await page.route(`${backend}/courses/${course.id}/students`, (route) => route.fulfill({ json: { data: [] } }));
  await page.clock.install();
  await page.goto(`/courses/${course.id}/rules`);
  const input = page.getByLabel('สายหลัง (นาที)');
  await expect(input).toBeVisible();
  await page.getByRole('link', { name: 'นักศึกษา', exact: true }).click();
  await expect(page).toHaveURL(/students/);
  await page.clock.fastForward(31_000);
  gate = new Promise((resolve) => { release = resolve; });
  await page.getByRole('link', { name: 'เกณฑ์', exact: true }).click();
  await input.fill('7');
  const done = page.waitForResponse((response) => response.url().endsWith('/rules'));
  release();
  await done;
  await expect(input).toHaveValue('7');
  await page.getByRole('button', { name: 'บันทึก' }).click();
  await expect.poll(() => Object.values(saved ?? {})).toContain(7);
});

test('a new review arriving does not swap the student the teacher is looking at', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const path = `${backend}/sessions/session-1/attendance`;
  const pending = (studentCode: string, fullName: string) => ({ ...attendanceRow, studentCode, fullName, status: 'pending', confidence: 0.4 });
  const second = pending('66000002', 'คนที่กำลังดู');
  const live = { ...attendance, session: { ...attendance.session, status: 'live' } };
  let rows = [second];
  await page.clock.install({ time: new Date(startsAt) });
  await page.route(path, (route) => route.fulfill({ json: { data: { ...live, rows } } }));
  let confirmed = '';
  await page.route(`${path}/*/review`, (route) => {
    confirmed = route.request().url();
    rows = rows.filter((row) => row !== second);
    return route.fulfill({ json: { data: { ...live, rows } } });
  });

  await page.goto(`/courses/${course.id}/checkin/session-1`);
  const review = page.getByRole('region', { name: 'ตรวจใบหน้า' });
  await expect(review.getByText('คนที่กำลังดู')).toBeVisible();
  rows = [pending('66000001', 'คนที่เพิ่งมา'), second];
  await page.clock.fastForward(5_100);
  await expect(review.getByRole('heading')).toContainText('2');
  await expect(review.getByText('คนที่กำลังดู')).toBeVisible();
  await review.getByRole('button', { name: 'ใช่', exact: true }).click();
  await expect(review.getByText('คนที่เพิ่งมา')).toBeVisible();
  expect(confirmed).toContain('66000002');
});

test('the review shows the registered photo and gets a new link when the camera photo has expired', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const photo = (name: string) => `${backend}/photo/${name}.svg`;
  await page.route(`${backend}/photo/*`, (route) => route.request().url().includes('expired')
    ? route.fulfill({ status: 403 })
    : route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' }));
  const registered = (studentCode: string) => ({ ...student, studentCode, hasLoggedIn: true, faceEnrolled: true, faceImageUrl: photo(studentCode) });
  await page.route(`${backend}/courses/${course.id}/students`, (route) => route.fulfill({ json: { data: [registered('66000002'), registered(student.studentCode)] } }));
  // คาบจบแล้ว ดึงเองทุก 4 นาที รูปใหม่ที่ได้ทันทีจึงมาจากการเห็นว่ารูปเสีย
  let link = photo('expired');
  await page.route(`${backend}/sessions/session-1/attendance`, (route) => {
    const row = { ...attendanceRow, status: 'pending', confidence: 0.4, imageUrl: link };
    link = photo('fresh');
    return route.fulfill({ json: { data: { ...attendance, rows: [row] } } });
  });
  await page.goto(`/courses/${course.id}/checkin/session-1`);
  const review = page.getByRole('region', { name: 'ตรวจใบหน้า' });
  await expect(review.getByAltText('รูปที่ลงทะเบียน')).toHaveAttribute('src', photo(student.studentCode));
  await expect(review.getByAltText('รูปจากกล้อง')).toHaveAttribute('src', photo('fresh'));
});

test('older sessions stay in the picker after opening one of them', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  await page.clock.install({ time: new Date('2026-12-12T03:00:00Z') });
  const session = (id: string, onDate: string) => ({ id, courseId: course.id, scheduleId: null, kind: 'class', title: null, onDate, startsAt: `${onDate}T02:00:00Z`, endsAt: `${onDate}T04:00:00Z`, roomName: '1', cancelled: false, status: 'ended' });
  const all = [session('old-2', '2026-09-15'), session('old-1', '2026-10-27'), session('new-1', '2026-12-11')];
  await page.route(`${backend}/courses/${course.id}/sessions?*`, (route) => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: { data: all.filter((item) => item.onDate >= query.get('from')! && item.onDate <= query.get('to')!) } });
  });
  await page.route(`${backend}/sessions/*/attendance`, (route) => route.fulfill({ json: { data: attendance } }));

  await page.goto(`/courses/${course.id}/checkin/new-1`);
  const earlier = page.getByRole('button', { name: 'คาบก่อนหน้า' });
  for (const id of ['old-1', 'old-2']) {
    await earlier.click();
    await expect(page).toHaveURL(new RegExp(`/checkin/${id}$`));
  }
  await earlier.click();
  await expect(page.getByText('ไม่มีคาบก่อนหน้านี้')).toBeVisible();
  await expect(earlier).toBeDisabled();
  for (const id of ['old-1', 'new-1']) {
    await page.getByRole('button', { name: 'คาบถัดไป' }).click();
    await expect(page).toHaveURL(new RegExp(`/checkin/${id}$`));
  }
});

test('being signed out while using the site explains why', async ({ context, page }) => {
  await setSession(context, 'teacher');
  const message = 'เข้าสู่ระบบใหม่';
  await page.route(`${backend}/auth/v1/logout*`, (route) => route.fulfill({ status: 204 }));
  await page.route(`${backend}/courses`, (route) => route.fulfill({ status: 401, json: { error: { code: 'UNAUTHORIZED', message } } }));
  await page.goto('/courses');
  await expect(page).toHaveURL(/\/login\?error=/);
  await expect(page.getByText(message, { exact: true })).toBeVisible();
});

test('the outside link and the list agree once the class has ended', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const trip = (brief: boolean) => ({ id: `trip-${brief}`, outAt: '2026-12-11T03:00:00Z', backAt: '2026-12-11T03:10:00Z', backBy: 'camera', seconds: 600, brief, imageUrl: null, suggestedBackAt: null });
  const row = (code: string, fullName: string, trips: object[]) => ({ ...attendanceRow, studentCode: code, fullName, outOfRoom: { ...attendanceRow.outOfRoom, trips } });
  const rows = [row('66000001', 'ออกนานจริง', [trip(false)]), row('66000002', 'ออกแป๊บเดียว', [trip(true)]), row('66000003', 'ไม่ได้ออก', [])];
  await page.route(`${backend}/sessions/session-1/attendance`, (route) => route.fulfill({ json: { data: { ...attendance, rows } } }));
  await page.goto(`/courses/${course.id}/checkin/session-1?show=out`);
  const roster = page.getByRole('region', { name: 'รายชื่อ' });
  await expect(roster.getByText('ออกนานจริง')).toBeVisible();
  await expect(roster.getByText('ออกแป๊บเดียว')).toHaveCount(0);
  await expect(roster.getByText('ไม่ได้ออก')).toHaveCount(0);
});

test('new leave requests appear without a reload and keep the note being typed', async ({ context, page }) => {
  await setSession(context, 'teacher');
  let requests: object[] = [leaveRequest];
  let fullLoads = 0;
  await page.route(`${backend}/leave-requests/pending`, (route) =>
    route.fulfill({ json: { data: requests.filter((request) => (request as typeof leaveRequest).status === 'pending') } }));
  await page.route(`${backend}/leave-requests/review`, (route) => { fullLoads += 1; return route.fulfill({ json: { data: requests } }); });
  await page.clock.install();
  await page.goto('/leave/review');
  const list = page.getByRole('region', { name: 'รายการใบลา' });
  const note = page.getByRole('textbox', { name: /หมายเหตุถึงนักศึกษา/ });
  await openLeave(page, leaveRequest.student.fullName);
  await note.fill('ขอใบตัวจริง');

  // ไม่มีอะไรเปลี่ยน ไม่โหลดรายการเต็มซ้ำ
  const loads = fullLoads;
  const polled = page.waitForResponse(`${backend}/leave-requests/pending`);
  await page.clock.runFor(10_000);
  await polled;
  expect(fullLoads).toBe(loads);

  requests = [{ ...leaveRequest, id: 'leave-2', student: { id: 'student-2', studentId: '66000002', fullName: 'คนที่สอง' } }, leaveRequest];
  await page.clock.runFor(10_000);
  await expect(list.getByText('คนที่สอง')).toBeVisible();
  await expect(page.getByLabel('รอตรวจ 2 ใบ')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'นักศึกษาทดสอบ' })).toBeVisible();
  await expect(note).toHaveValue('ขอใบตัวจริง');

  // นักศึกษาเช็กชื่อระหว่างที่อาจารย์เปิดใบนี้ค้างไว้ คำเตือนขึ้นเอง หมายเหตุยังอยู่
  requests = [requests[0], { ...leaveRequest, checkIn: { status: 'late', firstSeenAt: null } }];
  await page.clock.runFor(10_000);
  await expect(page.getByText('เช็กชื่อแล้ว (สาย) ถ้าอนุมัติ', { exact: false })).toBeVisible();
  await expect(note).toHaveValue('ขอใบตัวจริง');

  // ตรวจจากอีกแท็บแล้ว ใบนั้นหายจากรายการรอตรวจ
  requests = [{ ...requests[0], status: 'approved' }, leaveRequest];
  await page.clock.runFor(10_000);
  await expect(list.getByText('คนที่สอง')).toBeHidden();
});

test('the home page shows new leave requests without a reload', async ({ context, page }) => {
  await setSession(context, 'teacher');
  let requests: object[] = [];
  await page.route(`${backend}/courses`, (route) => route.fulfill({ json: { data: [course] } }));
  for (const path of [`/courses/${course.id}/sessions?*`, `/courses/${course.id}/schedules`, `/courses/${course.id}/overrides?*`, '/live/sessions?*']) {
    await page.route(backend + path, (route) => route.fulfill({ json: { data: [] } }));
  }
  await page.route(`${backend}/leave-requests/pending`, (route) => route.fulfill({ json: { data: requests } }));
  await page.clock.install();
  await page.goto('/');
  const card = page.getByRole('region', { name: /ใบลารอตรวจ/ });
  await expect(page.getByRole('heading', { name: 'วันนี้ไม่มีคาบ' })).toBeVisible();
  await expect(card).toBeHidden();
  requests = [leaveRequest];
  await page.clock.runFor(10_000);
  await expect(card.getByText('นักศึกษาทดสอบ')).toBeVisible();
});

test('the home page left open moves to the new week by itself', async ({ context, page }) => {
  // นาฬิกาในหน้าเดินไปถึงวันจันทร์ ถ้ารันวันอาทิตย์ บัตร 1 ชั่วโมงจะหมดอายุก่อน
  await setSession(context, 'teacher', 2 * 86_400);
  await page.route(`${backend}/courses`, (route) => route.fulfill({ json: { data: [course] } }));
  for (const path of [`/courses/${course.id}/sessions?*`, `/courses/${course.id}/schedules`, `/courses/${course.id}/overrides?*`, '/live/sessions?*', '/leave-requests/pending']) {
    await page.route(backend + path, (route) => route.fulfill({ json: { data: [] } }));
  }
  // คืนวันอาทิตย์ ก่อนเที่ยงคืน 1 นาที
  const now = new Date();
  const sunday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - now.getUTCDay(), 16, 59));
  await page.clock.install({ time: sunday });
  await page.goto('/');
  // หน้าแรกจากเซิร์ฟเวอร์ใช้วันจริง รอให้หน้าใช้นาฬิกาที่ตั้งไว้ก่อน
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`อาทิตย์ที่ ${sunday.getUTCDate()} `);
  const today = page.locator('.cp-day[data-today=true] h3');
  await expect(today).toHaveText('อาทิตย์');
  const next = new Date(sunday.getTime() + 86_400_000).toISOString().slice(0, 10);
  const asked = page.waitForRequest((request) => request.url().includes(`/sessions?from=${next}`));
  await page.clock.runFor(120_000);
  await asked;
  await expect(today).toHaveText('จันทร์');
});

test('the camera list left open moves to the new day by itself', async ({ context, page }) => {
  await setSession(context, 'teacher');
  const asked: (string | null)[] = [];
  await page.route(`${backend}/live/sessions?*`, (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('date'));
    return route.fulfill({ json: { data: [] } });
  });
  // คืนก่อน เหลือ 1 นาทีเที่ยงคืนเวลาไทย
  const now = new Date();
  const night = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1, 16, 59));
  await page.clock.install({ time: night });
  await page.goto('/live');
  await expect(page.getByText('วันนี้ไม่มีคาบ')).toBeVisible();
  await page.clock.runFor(120_000);
  await expect.poll(() => asked.at(-1)).toBe(new Date(night.getTime() + 8 * 3600_000).toISOString().slice(0, 10));
  await expect(page.getByText('วันนี้ไม่มีคาบ')).toBeVisible();
  await expect(page.getByRole('button', { name: 'วันถัดไป' })).toBeDisabled();
});

test('a teacher adds students by pasting a whole table or choosing an Excel file', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const entry = { ...student, hasLoggedIn: true, faceEnrolled: true, faceImageUrl: null };
  const roster = [entry];
  const sent: string[][] = [];
  await page.route(`${backend}/courses/${course.id}/students`, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: roster } });
    const codes: string[] = route.request().postDataJSON().codes.split('\n');
    sent.push(codes);
    const added = codes.filter((code) => !roster.some((item) => item.studentCode === code));
    roster.push(...added.map((studentCode) => ({ ...entry, studentCode, fullName: '', hasLoggedIn: false })));
    return route.fulfill({ json: { data: { added, alreadyEnrolled: codes.filter((code) => !added.includes(code)), invalid: [] } } });
  });
  await page.goto(`/courses/${course.id}/students`);
  const open = page.getByRole('button', { name: 'เพิ่มนักศึกษา', exact: true });
  const dialog = page.getByRole('dialog', { name: 'เพิ่มนักศึกษา' });
  const list = dialog.getByRole('textbox', { name: 'รายชื่อนักศึกษา' });
  const add = (count: number) => dialog.getByRole('button', { name: `เพิ่ม ${count} คน`, exact: true });

  // วางทั้งตาราง เหลือเฉพาะรหัสกับชื่อ รหัสที่ผิดหลักไม่ถูกส่งไป
  await open.click();
  await expect(dialog.getByRole('button', { name: 'เพิ่ม', exact: true })).toBeDisabled();
  await list.evaluate((element, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, 'ลำดับ\tรหัสนักศึกษา\tชื่อ - สกุล\n1\t66000001\tนายสมมติ ทดลองเรียน\n2\t66000002\tนางสาวตัวอย่าง ใจดี\n3\t6600003\tนายทดสอบ ระบบ\n');
  await expect(list).toHaveValue('66000001 นายสมมติ ทดลองเรียน\n66000002 นางสาวตัวอย่าง ใจดี\n6600003 นายทดสอบ ระบบ');
  await expect(dialog.getByRole('status')).toHaveText('อยู่ในวิชาแล้ว 1 คน');
  await expect(dialog.getByText('รหัสไม่ใช่ 8 หลัก 1 รายการ: 6600003')).toBeVisible();
  await add(1).click();
  await expect(page.getByRole('heading', { name: 'นักศึกษา 2 คน' })).toBeVisible();
  expect(sent).toEqual([['66000002']]);

  // ที่ยังผิดเหลือไว้ให้แก้ แก้แล้วเพิ่มต่อได้เลย
  await expect(list).toHaveValue('6600003');
  await list.fill('66000003');
  await add(1).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'นักศึกษา 3 คน' })).toBeVisible();

  // เปิดใหม่ต้องว่าง ไฟล์ที่ไม่ใช่ Excel บอกเหตุผล เลือกไฟล์ถูกแล้วรายชื่อขึ้นในช่อง
  roster.splice(1);
  await page.reload();
  await open.click();
  await expect(list).toHaveValue('');
  const file = dialog.getByLabel('ไฟล์รายชื่อนักศึกษา');
  await file.setInputFiles({ name: 'รายชื่อ.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-') });
  await expect(dialog.getByRole('alert')).toHaveText('เลือกไฟล์ .xlsx ขนาดไม่เกิน 5 MB');
  await file.setInputFiles({ name: 'เสีย.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('not a workbook') });
  await expect(dialog.getByRole('alert')).toHaveText('เปิดไฟล์ Excel ไม่ได้ เลือกไฟล์ใหม่');
  await file.setInputFiles('e2e/fixtures/students.xlsx');
  await expect(list).toHaveValue('66000001 นายสมมติ ทดลองเรียน\n66000002 นางสาวตัวอย่าง ใจดี\n66000003 นายทดสอบ ระบบ');
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  // เปิดเลือกไฟล์แล้วกดยกเลิก เบราว์เซอร์ส่ง cancel ขึ้นมาจากช่องไฟล์ หน้าต่างต้องยังอยู่พร้อมรายชื่อเดิม
  await file.dispatchEvent('cancel', { bubbles: true });
  await page.waitForTimeout(300);
  await expect(dialog).toBeVisible();
  await expect(list).toHaveValue(/^66000001 /);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await open.click();
  await expect(list).toHaveValue('');
  await expect(dialog.getByText('students.xlsx')).toHaveCount(0);
});

test('an empty course tells the teacher that students come in by themselves', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  await page.route(`${backend}/courses/${course.id}/students`, (route) => route.fulfill({ json: { data: [] } }));
  await page.goto(`/courses/${course.id}/students`);
  await expect(page.getByText('นักศึกษาที่อัปโหลดตารางเรียนตรงกับวิชานี้จะเข้ามาเอง')).toBeVisible();
});

test('students who upload a timetable appear in the roster without a reload', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const entry = { ...student, hasLoggedIn: true, faceEnrolled: true, faceImageUrl: null };
  let roster = [entry];
  await page.route(`${backend}/courses/${course.id}/students`, (route) => route.fulfill({ json: { data: roster } }));
  await page.clock.install();
  await page.goto(`/courses/${course.id}/students`);
  await expect(page.getByRole('heading', { name: 'นักศึกษา 1 คน' })).toBeVisible();
  roster = [entry, { ...entry, studentCode: '66000002', fullName: 'คนที่สอง' }];
  await page.clock.runFor(30_000);
  await expect(page.getByRole('heading', { name: 'นักศึกษา 2 คน' })).toBeVisible();
});

test('the account menu shows who is signed in and remembers dark mode', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.route(`${backend}/courses`, (route) => route.fulfill({ json: { data: [course] } }));
  await page.goto('/courses');
  const html = page.locator('html');
  const trigger = page.getByRole('button', { name: /อาจารย์/ });
  const menu = page.getByRole('group', { name: 'บัญชีและการตั้งค่า' });

  await trigger.click();
  await expect(menu).toContainText('teacher@example.test');
  await expect(page).toHaveURL('/courses');
  const dark = menu.getByRole('switch', { name: 'โหมดมืด' });
  await expect(dark).not.toBeChecked();
  await dark.click();
  await expect(dark).toBeChecked();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  // เลื่อนจากเมนูกลับมาที่ปุ่มยังเปิดอยู่ เอาเมาส์ออกไปแล้วปิดเอง
  await trigger.hover();
  await page.waitForTimeout(400);
  await expect(menu).toBeVisible();
  await page.mouse.move(900, 500, { steps: 5 });
  await expect(menu).toBeHidden();

  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');

  // คีย์บอร์ด: เปิดแล้วไปที่ปุ่มแรก Esc แล้วกลับมาที่เดิม
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(dark).toBeFocused();
  await page.keyboard.press('Space');
  await expect(html).not.toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await menu.getByRole('button', { name: 'ออกจากระบบ' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('language switch translates the page, dates and API errors, and is kept after reload', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await page.route(`${backend}/courses`, (route) => route.fulfill({ json: { data: [course] } }));
  await page.route(`${backend}/teacher/timetable`, (route) =>
    route.fulfill({ status: 503, json: { error: { code: 'DB_DOWN', message: 'เชื่อมต่อฐานข้อมูลไม่ได้ ลองใหม่' } } }));
  await page.goto('/courses');
  const html = page.locator('html');
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText('รายวิชา');

  await page.getByRole('button', { name: /อาจารย์/ }).click();
  await page.getByRole('button', { name: 'English' }).click();
  await expect(html).toHaveAttribute('lang', 'en');
  await expect(heading).toHaveText('Courses');
  await expect(page.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(html).toHaveAttribute('lang', 'en');
  await expect(heading).toHaveText('Courses');
  // ชื่อวิชาเป็นข้อมูลของผู้ใช้ ไม่แปล
  await expect(page.getByText(course.name).first()).toBeVisible();
  await page.getByRole('button', { name: 'Clear teaching schedules' }).click();
  await page.getByRole('button', { name: 'Clear schedules', exact: true }).click();
  await expect(page.getByText("Couldn't reach the database. Try again.")).toBeVisible();

  await page.getByRole('button', { name: /Teacher/ }).click();
  await page.getByRole('button', { name: '中文' }).click();
  await expect(html).toHaveAttribute('lang', 'zh');
  await expect(heading).toHaveText('课程');
  await page.getByRole('button', { name: 'ไทย' }).click();
  await expect(heading).toHaveText('รายวิชา');
});

test('teacher clears the timetable from the courses page after confirming', async ({ context, page }) => {
  await setSession(context, 'teacher');
  let cleared = 0;
  await page.route(`${backend}/courses`, (route) => route.fulfill({ json: { data: [course] } }));
  await page.route(`${backend}/teacher/timetable`, (route) => {
    expect(route.request().method()).toBe('DELETE');
    cleared += 1;
    return route.fulfill({ json: { data: { ok: true } } });
  });
  await page.goto('/courses');
  await page.getByRole('button', { name: 'ล้างตารางสอน' }).click();
  await page.getByRole('button', { name: 'ยกเลิก' }).click();
  expect(cleared).toBe(0);
  await page.getByRole('button', { name: 'ล้างตารางสอน' }).click();
  await page.getByRole('button', { name: 'ล้างตาราง', exact: true }).click();
  await expect(page.getByText('ล้างตารางสอนแล้ว')).toBeVisible();
  expect(cleared).toBe(1);
});

// ความสูงของกล่องทุกเฟรมหลังกด เล่นแอนิเมชันช้าลง 5 เท่า เครื่องที่ข้ามเฟรมก็ยังเห็นครบทุกช่วง
async function heights(page: Page, box: Locator, act: () => Promise<unknown>) {
  const motion = await page.context().newCDPSession(page);
  await motion.send('Animation.enable');
  await motion.send('Animation.setPlaybackRate', { playbackRate: 0.2 });
  await box.evaluate((element) => {
    const seen: number[] = [];
    const watch = { seen, on: true };
    (window as unknown as { watch: typeof watch }).watch = watch;
    const look = () => { seen.push(element.getBoundingClientRect().height); if (watch.on) requestAnimationFrame(look); };
    look();
  });
  await act();
  await page.waitForTimeout(1600);
  const seen = await page.evaluate(() => {
    const { watch } = window as unknown as { watch: { seen: number[]; on: boolean } };
    watch.on = false;
    return watch.seen;
  });
  await motion.send('Animation.setPlaybackRate', { playbackRate: 1 });
  await motion.detach();
  return seen;
}
const steps = (seen: number[]) => new Set(seen.map(Math.round).filter((height) => Math.abs(height - seen[0]) > 2 && Math.abs(height - seen.at(-1)!) > 2)).size;

test('sections fold as smoothly as they open', async ({ page, context }) => {
  await setSession(context, 'admin');
  await page.route(backend + '/admin/rooms', route => route.fulfill({ json: { data: ['141', '3102', '351', '213A'].map(name => ({ id: name, name })) } }));
  await page.goto('/admin/rooms');
  const section = page.locator('details').filter({ hasText: 'ตึก 3' }).first();
  const title = section.locator('summary').first();
  await expect(title).toBeVisible();
  await page.waitForTimeout(400);
  const opening = await heights(page, section, () => title.click());
  expect(opening.at(-1)! - opening[0]).toBeGreaterThan(40);
  const closing = await heights(page, section, () => title.click());
  expect(steps(closing), `${closing.map(Math.round)}`).toBeGreaterThan(4);
  expect(Math.abs(closing.at(-1)! - opening[0])).toBeLessThan(1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await title.click();
  expect(steps(await heights(page, section, () => title.click()))).toBeLessThan(2);
});

test('long overview lists open and fold smoothly, even when clicked quickly', async ({ page, context }) => {
  await setSession(context, 'admin');
  const courses = Array.from({ length: 12 }, (_, index) => ({ id: `c${index}`, code: `CS${100 + index}`, name: `วิชา ${index}`, section: null, teacherId: 't1' }));
  const counts = { present: 1, late: 0, absent: 3, leave: 0, pending: 0, total: 4 };
  await page.route(`${backend}/admin/**`, (route) => route.fulfill({ json: { data: [] } }));
  await page.route(`${backend}/live/**`, (route) => route.fulfill({ json: { data: [] } }));
  await page.route(`${backend}/courses`, (route) => route.fulfill({ json: { data: courses } }));
  await page.route(`${backend}/courses/*/schedules`, (route) => route.fulfill({ json: { data: [] } }));
  await page.route(`${backend}/courses/*/reports/attendance*`, (route) => route.fulfill({ json: { data: {
    course: courses[0], summary: { totalSessions: 1, totalStudents: 1, counts, attendanceRate: 25 },
    sessions: [{ sessionId: 's', onDate: '2026-12-11', startsAt, endsAt, kind: 'class', title: null, roomName: '1', counts }],
    students: [{ studentCode: '66000001', fullName: 'คนที่ขาด', userId: null, counts, totalSessions: 4, attendanceRate: 25, outOfRoomSeconds: 0, sessions: [] }],
  } } }));
  await page.goto('/admin');
  for (const [name, few] of [['รายวิชา', 8], [/ขาดเรียนบ่อย/, 5]] as const) {
    const section = page.getByRole('region', { name, exact: typeof name === 'string' });
    const rows = section.locator('tbody tr, li');
    await expect(rows).toHaveCount(few);
    await section.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1200);
    const more = section.getByRole('button', { name: /^(ดูทั้งหมด|ย่อ)/ });
    const opening = await heights(page, section, () => more.click());
    await expect(rows).toHaveCount(12);
    expect(steps(opening), `${opening.map(Math.round)}`).toBeGreaterThan(4);
    const closing = await heights(page, section, () => more.click());
    await expect(rows).toHaveCount(few);
    expect(steps(closing), `${closing.map(Math.round)}`).toBeGreaterThan(4);
    expect(Math.abs(closing.at(-1)! - opening[0])).toBeLessThan(1);
    // ความสูงลดลงอย่างเดียว ไม่กระตุกตอนจบ
    expect(closing.every((height, index) => !index || height <= closing[index - 1] + 0.5), `${closing.map(Math.round)}`).toBe(true);
    await more.evaluate((button: HTMLButtonElement) => button.click());
    await page.waitForTimeout(80);
    await more.evaluate((button: HTMLButtonElement) => button.click());
    await page.waitForTimeout(80);
    await more.evaluate((button: HTMLButtonElement) => button.click());
    await page.waitForTimeout(500);
    await expect(rows).toHaveCount(12);
    await expect(more).toHaveText('ย่อ');
    expect(Math.abs((await section.boundingBox())!.height - opening.at(-1)!)).toBeLessThan(1);
  }
});

test('the exit window keeps its content while closing and forgets typed times', async ({ context, page }) => {
  await setSession(context, 'teacher');
  await mockCourse(page);
  const trip = { id: 'trip-1', outAt: '2026-12-11T03:00:00Z', backAt: '2026-12-11T03:10:00Z', backBy: 'camera', seconds: 600, brief: false, imageUrl: null, suggestedBackAt: null };
  const row = { ...attendanceRow, outOfRoom: { ...attendanceRow.outOfRoom, trips: [trip] } };
  await page.route(`${backend}/sessions/session-1/attendance`, (route) => route.fulfill({ json: { data: { ...attendance, rows: [row] } } }));
  await page.goto(`/courses/${course.id}/checkin/session-1`);
  const chip = page.getByRole('row').getByRole('button', { name: /10:00/ });
  await chip.click();
  const dialog = page.getByRole('dialog');
  const time = dialog.locator('input[type=time]');
  await expect(time).toHaveValue('10:10');
  await time.fill('10:20', { force: true });
  await page.waitForTimeout(400);
  const closing = await page.evaluate(async () => {
    const element = document.querySelector<HTMLDialogElement>('dialog.cp-dialog[open]')!;
    const seen: { opacity: number; height: number }[] = [];
    element.querySelector<HTMLButtonElement>('button[aria-label=ปิด]')!.click();
    const until = performance.now() + 160;
    while (performance.now() < until) {
      await new Promise(requestAnimationFrame);
      if (performance.now() > until) break;
      seen.push({ opacity: Number(getComputedStyle(element).opacity), height: element.offsetHeight });
    }
    return seen;
  });
  expect(closing.some(({ opacity }) => opacity > 0.05 && opacity < 0.95), JSON.stringify(closing)).toBe(true);
  expect(new Set(closing.map(({ height }) => height)).size, JSON.stringify(closing)).toBe(1);
  await expect(dialog).toHaveCount(0);
  await chip.click();
  await expect(time).toHaveValue('10:10');
});
