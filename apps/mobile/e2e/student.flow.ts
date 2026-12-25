import { expect, test, type Page } from '@playwright/test';
import { allowFiles, attach, button, courses, fail, history, json, leaveRequest, offline, raw, replies, sessions, start, tab, text, timetable } from './app';

const joined = { id: 'g1', code: 'ge 101', name: 'ภาษาอังกฤษ', section: '2' };
const joinedStudies = { from: '2026-12-20', to: '2026-12-30', courses: [...courses, joined], sessions };
const joinedReport = { 'GET /me/reports/attendance/g1': { student: { counts: { present: 0, late: 0, absent: 0, leave: 0, pending: 0, total: 0 }, attendanceRate: 0, sessions: [] } } };

test.describe('ตารางเรียน', () => {
  test('เห็นคาบถัดไป กดดูวิชา แล้วย้อนกลับมาที่เดิม', async ({ page }) => {
    await start(page);
    await button(page, /คาบถัดไป.*อีก 25 นาที.*09:00–12:00/).click();
    await expect(text(page, 'ประวัติเข้าเรียน')).toBeVisible();
    await button(page, 'ย้อนกลับไปตารางเรียน').click();
    await expect(button(page, /คาบถัดไป/)).toBeVisible();
  });

  test('เวลาเดินเอง ถึงเวลาแล้วเป็นกำลังเรียน เลิกแล้วไปคาบต่อไป', async ({ page }) => {
    await start(page);
    await expect(button(page, /คาบถัดไป/)).toBeVisible();
    await page.clock.fastForward('30:00');
    await expect(button(page, /กำลังเรียน.*เหลืออีก 2 ชม. 55 นาที/)).toBeVisible();
    await page.clock.fastForward('03:00:00');
    await expect(button(page, /สอบถัดไป.*18:00–21:00/)).toBeVisible();
  });

  test('เปิดค้างข้ามเที่ยงคืน โหลดของวันใหม่เอง', async ({ page }) => {
    const api = await start(page);
    await expect(button(page, /คาบถัดไป/)).toBeVisible();
    let loaded = 0;
    const studies = api['GET /me/studies'];
    api['GET /me/studies'] = (route: Parameters<typeof json>[0]) => { loaded++; return json(route, studies); };
    await page.clock.fastForward('15:30:00');
    await expect(text(page, 'วันศุกร์ที่ 25 ธันวาคม')).toBeVisible();
    await expect.poll(() => loaded).toBe(1);
  });

  test('โหลดไม่ได้แล้วกดลองใหม่ได้', async ({ page }) => {
    const api = await start(page, { api: replies({ 'GET /me/studies': fail(503, 'DB_UNAVAILABLE', 'x') }) });
    await expect(text(page, 'ยังโหลดตารางเรียนไม่ได้ กรุณาลองอีกครั้ง')).toBeVisible();
    api['GET /me/studies'] = { from: '2026-12-20', to: '2026-12-30', courses, sessions };
    await button(page, 'ลองใหม่').click();
    await expect(button(page, /คาบถัดไป/)).toBeVisible();
    await expect(page.getByText('ยังโหลดตารางเรียนไม่ได้')).toHaveCount(0);
  });

  test('ยังไม่มีวิชา ชวนให้อัปโหลดตาราง', async ({ page }) => {
    await start(page, { api: replies({ 'GET /me/studies': { from: '2026-12-20', to: '2026-12-30', courses: [], sessions: [] }, 'GET /me/timetable': null }) });
    await button(page, 'อัปโหลดตารางเรียน').click();
    await expect(text(page, 'รูปภาพหรือ PDF ไม่เกิน 10 MB')).toBeVisible();
  });
});

test.describe('เครื่องตั้งเวลาต่างประเทศ', () => {
  test.use({ timezoneId: 'America/New_York' });
  test('วันและเวลายังเป็นเวลาไทย', async ({ page }) => {
    await start(page);
    await expect(text(page, 'วันพฤหัสบดีที่ 24 ธันวาคม')).toBeVisible();
    await expect(button(page, /คาบถัดไป.*09:00–12:00/)).toBeVisible();
    await tab(page, 'การลา').click();
    await button(page, 'ยื่นคำขอลา').click();
    await page.getByRole('combobox', { name: 'รายวิชา' }).click();
    await page.getByRole('radio', { name: /CE360/ }).click();
    await page.getByRole('combobox', { name: 'วันและคาบเรียน' }).click();
    await expect(page.getByRole('radio', { name: /พฤ\. 24 ธ\.ค\..*09:00–12:00/ })).toBeVisible();
  });
});

test.describe('รายวิชาจากตารางที่อัปโหลด', () => {
  const openCourse = async (page: Parameters<typeof tab>[0]) => {
    await tab(page, 'รายวิชา').click();
    await button(page, /GE101/).click();
    await expect(button(page, 'เข้าร่วมรายวิชา')).toBeVisible();
  };
  const enroll = (route: Parameters<typeof json>[0]) => json(route, { results: [{ index: 0, status: 'enrolled', message: '', courseId: 'g1' }] });

  test('กดเข้าร่วมแล้วเป็นหน้าวิชาจริง', async ({ page }) => {
    const api = await start(page, { api: replies(joinedReport) });
    await openCourse(page);
    api['POST /me/timetable/enroll'] = (route: Parameters<typeof json>[0]) => { api['GET /me/studies'] = joinedStudies; return enroll(route); };
    await button(page, 'เข้าร่วมรายวิชา').click();
    await expect(text(page, 'ประวัติเข้าเรียน')).toBeVisible();
    await expect(page.getByText('จากตารางที่อัปโหลด').filter({ visible: true })).toHaveCount(0);
  });

  test('เข้าร่วมสำเร็จแต่โหลดต่อไม่ได้ ไม่บอกว่าเข้าร่วมล้มเหลว', async ({ page }) => {
    const api = await start(page, { api: replies(joinedReport) });
    await openCourse(page);
    api['POST /me/timetable/enroll'] = (route: Parameters<typeof json>[0]) => { api['GET /me/studies'] = offline; return enroll(route); };
    await button(page, 'เข้าร่วมรายวิชา').click();
    await expect(button(page, 'เข้าร่วมรายวิชา')).toHaveCount(0);
    await expect(text(page, 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง')).toBeVisible();
    await expect(page.getByText('ไม่พบรายวิชา').filter({ visible: true })).toHaveCount(0);
    api['GET /me/studies'] = joinedStudies;
    await button(page, 'ลองใหม่').click();
    await expect(text(page, 'ประวัติเข้าเรียน')).toBeVisible();
  });

  test('เข้าร่วมจากหน้าอื่นไปแล้ว หน้าที่เปิดค้างเปลี่ยนเป็นวิชาจริง', async ({ page }) => {
    const api = await start(page, { api: replies(joinedReport) });
    await openCourse(page);
    await tab(page, 'บัญชี').click();
    api['GET /me/studies'] = joinedStudies;
    await page.clock.fastForward('01:00');
    await tab(page, 'รายวิชา').click();
    await expect(text(page, 'ประวัติเข้าเรียน')).toBeVisible();
    await expect(page.getByText('ไม่พบรายวิชา').filter({ visible: true })).toHaveCount(0);
  });

  test('เข้าร่วมไม่ได้ บอกเหตุผลและอยู่หน้าเดิม', async ({ page }) => {
    await start(page, { api: replies({ 'POST /me/timetable/enroll': { results: [{ index: 0, status: 'unmatched', message: 'ยังไม่พบรายวิชานี้ในระบบ' }] } }) });
    await openCourse(page);
    await button(page, 'เข้าร่วมรายวิชา').click();
    await expect(text(page, 'ยังไม่พบรายวิชานี้ในระบบ')).toBeVisible();
    await expect(button(page, 'เข้าร่วมรายวิชา')).toBeEnabled();
  });
});

test('ประวัติเข้าเรียน ไม่มีคาบที่ยังไม่เริ่ม กรองตามผลและล้างตัวกรองได้', async ({ page }) => {
  const api = replies();
  const { student } = api['GET /me/reports/attendance/c1'] as { student: object };
  const later = { ...history[0], sessionId: 'later', onDate: '2026-12-30', startsAt: '2026-12-30T09:00:00+07:00', endsAt: '2026-12-30T12:00:00+07:00', status: 'unrecorded' };
  api['GET /me/reports/attendance/c1'] = { student: { ...student, sessions: [...history, later] } };
  await start(page, { api });
  await tab(page, 'รายวิชา').click();
  await button(page, /CE360/).click();
  const rows = page.getByLabel(/09:00–12:00, (มาเรียน|มาสาย|ขาด)/).filter({ visible: true });
  await expect(rows).toHaveCount(history.length);
  await expect(page.getByLabel(/ยังไม่มีผล/)).toHaveCount(0);
  await button(page, 'ตัวกรอง').click();
  await page.getByRole('radio', { name: 'ขาด', exact: true }).click();
  await button(page, /12 ธันวาคม.*1 คาบ/).click();
  // ปิดโดยไม่กดดูผล รายการต้องเหมือนเดิม
  await button(page, 'ปิด').click();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(rows).toHaveCount(3);
  await button(page, 'ตัวกรอง').click();
  await expect(button(page, 'ดู 3 คาบ')).toBeVisible();
  await page.getByRole('radio', { name: 'ขาด', exact: true }).click();
  await button(page, /12 ธันวาคม.*1 คาบ/).click();
  await page.getByRole('radio', { name: 'มาสาย', exact: true }).click();
  await expect(button(page, 'ไม่มีคาบตามที่เลือก')).toBeDisabled();
  await page.getByRole('radio', { name: 'ขาด', exact: true }).click();
  await button(page, 'ดู 1 คาบ').click();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(rows).toHaveCount(1);
  await button(page, 'เลิกกรอง 12 ธ.ค. 2569').click();
  await button(page, 'ตัวกรอง 1').click();
  await button(page, 'ล้างตัวกรอง').click();
  await button(page, 'ดู 3 คาบ').click();
  await expect(rows).toHaveCount(history.length);
});

test('กรองใบลาตามวิชาและสถานะ แล้วล้างได้', async ({ page }) => {
  await start(page, { api: replies({ 'GET /leave-requests/mine': [leaveRequest('l1', 'approved'), leaveRequest('l2', 'pending', sessions[1])] }) });
  await tab(page, 'การลา').click();
  const cards = page.getByRole('button', { name: /CE(360|401),/ }).filter({ visible: true });
  await expect(cards).toHaveCount(2);
  await button(page, 'ตัวกรอง').click();
  await page.getByRole('radio', { name: 'โครงงานวิศวกรรม' }).click();
  await button(page, 'ดู 1 ใบ').click();
  await expect(cards).toHaveCount(1);
  await page.getByRole('radio', { name: /^อนุมัติแล้ว 0/ }).click();
  await expect(text(page, 'ไม่มีใบลาตามที่เลือก')).toBeVisible();
  await button(page, 'เลิกกรอง โครงงานวิศวกรรม').click();
  await expect(cards).toHaveCount(1);
});

test('มีใบลาวิชาเดียวก็เลือกรายวิชาได้ สถานะที่ไม่มีใบลาก็ล้างตัวกรองได้', async ({ page }) => {
  await start(page, { api: replies({ 'GET /leave-requests/mine': [leaveRequest('l1', 'pending')] }) });
  await tab(page, 'การลา').click();
  const cards = page.getByRole('button', { name: /CE360,/ }).filter({ visible: true });
  await button(page, 'ตัวกรอง').click();
  await page.getByRole('radio', { name: 'วิศวกรรมซอฟต์แวร์' }).click();
  await button(page, 'ดู 1 ใบ').click();
  await expect(button(page, 'เลิกกรอง วิศวกรรมซอฟต์แวร์')).toBeVisible();
  await expect(cards).toHaveCount(1);
  await page.getByRole('radio', { name: /^อนุมัติแล้ว 0/ }).click();
  await expect(cards).toHaveCount(0);
  await button(page, 'ตัวกรอง 1').click();
  await expect(button(page, 'ไม่มีใบลาตามที่เลือก')).toBeDisabled();
  await expect(page.getByText('ไม่มีใบลาตามที่เลือก').filter({ visible: true })).toHaveCount(3);
  await button(page, 'ล้างตัวกรอง').click();
  // กดได้เฉพาะวันที่มีใบลา
  await expect(page.getByRole('button', { name: /25 ธันวาคม/ })).toHaveCount(0);
  await button(page, /26 ธันวาคม.*1 ใบ/).click();
  await button(page, 'ดู 1 ใบ').click();
  await expect(cards).toHaveCount(1);
  await button(page, 'เลิกกรอง 26 ธ.ค. 2569').click();
  await expect(cards).toHaveCount(1);
});

test.describe('ท่าทางบนมือถือ', () => {
  const swipe = async (page: Page, from: [number, number], to: [number, number], hold = 0) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 8 });
    if (hold) await page.waitForTimeout(hold);
    await page.mouse.up();
  };

  test('ปัดขวาจากขอบหรือกลางจอย้อนกลับไปหน้าเดิม ปัดนิดเดียวหรือปัดซ้ายไม่ย้อน', async ({ page }) => {
    await start(page);
    for (const [name, at] of [['รายวิชา', 'ย้อนกลับไปรายวิชา'], ['ตารางเรียน', 'ย้อนกลับไปตารางเรียน']]) {
      await tab(page, name).click();
      await button(page, name === 'รายวิชา' ? /CE360/ : /คาบถัดไป/).click();
      const back = button(page, at);
      await expect(back).toBeVisible();
      await swipe(page, [6, 500], [60, 504], 200);
      await expect(back).toBeVisible();
      await swipe(page, [360, 500], [150, 504]);
      await expect(back).toBeVisible();
      await swipe(page, [name === 'รายวิชา' ? 6 : 120, 500], [370, 510]);
      await expect(back).toHaveCount(0);
      await expect(button(page, name === 'รายวิชา' ? /CE360/ : /คาบถัดไป/)).toBeVisible();
    }
    // ไม่มีหน้าซ้อนอยู่แล้ว ปัดขอบไม่เปลี่ยนอะไร
    await swipe(page, [6, 500], [260, 510]);
    await expect(button(page, /คาบถัดไป/)).toBeVisible();
  });

  test('ตอนมีแอนิเมชัน หน้าเดิมโผล่ตามนิ้วและปัดกลับได้ครบ', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await start(page);
    for (let round = 0; round < 3; round += 1) {
      await button(page, /คาบถัดไป/).click();
      await expect(button(page, 'ย้อนกลับไปตารางเรียน')).toBeVisible();
      await page.waitForTimeout(500);
      await page.mouse.move(6, 500);
      await page.mouse.down();
      await page.mouse.move(200, 505, { steps: 8 });
      if (!round) await page.screenshot({ path: test.info().outputPath('mid.png') });
      await page.mouse.up();
      await expect(button(page, 'ย้อนกลับไปตารางเรียน')).toHaveCount(0);
      await expect(button(page, /คาบถัดไป/)).toBeInViewport({ ratio: 1 });
    }
    expect(errors).toEqual([]);
  });

  test('ปัดย้อนจากฟอร์มใบลา ที่กรอกไว้ยังอยู่', async ({ page }) => {
    await start(page);
    await tab(page, 'การลา').click();
    await button(page, 'ยื่นคำขอลา').click();
    await page.getByRole('textbox', { name: 'เหตุผลการลา' }).fill('มีไข้สูง');
    await swipe(page, [6, 1000], [300, 1000]);
    await button(page, 'กรอกคำขอลาต่อ').click();
    await expect(page.getByRole('textbox', { name: 'เหตุผลการลา' })).toHaveValue('มีไข้สูง');
  });

  test('ปัดบนแถบวันที่เปลี่ยนวัน สุดสัปดาห์แล้วอยู่ที่เดิม', async ({ page }) => {
    await start(page);
    const day = (date: string) => expect(page.getByText(new RegExp(`ที่ ${date} ธันวาคม`)).filter({ visible: true }).first()).toBeVisible();
    await day('24');
    const box = (await page.getByRole('tab', { name: /24 ธันวาคม/ }).boundingBox())!;
    const y = box.y + box.height / 2;
    const left = () => swipe(page, [300, y], [120, y + 8]);
    await day('24');
    await left();
    await day('25');
    await left();
    await left();
    await day('26');
    await swipe(page, [120, y], [300, y + 8]);
    await day('25');
    // เลื่อนขึ้นลงไม่ใช่การเปลี่ยนวัน
    await swipe(page, [200, 900], [170, 700]);
    await day('25');
  });

  for (const motion of ['reduce', 'no-preference'] as const) test(`ปัดซ้ายขวาเปลี่ยนแท็บ สุดแท็บแล้วอยู่ที่เดิม (${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await start(page);
    const at = (name: string) => expect(page.getByRole('heading', { name, exact: true })).toBeInViewport({ ratio: 1 });
    const left = () => swipe(page, [340, 900], [60, 910]);
    const right = () => swipe(page, [60, 900], [340, 910]);
    await at('ตารางเรียน');
    await right();
    await at('ตารางเรียน');
    // ลากนิดเดียวแล้วปล่อย กลับที่เดิม
    await swipe(page, [340, 900], [280, 904], 200);
    await at('ตารางเรียน');
    for (const name of ['รายวิชาของฉัน', 'การลา', 'บัญชีของฉัน', 'บัญชีของฉัน']) { await left(); await at(name); }
    for (const name of ['การลา', 'รายวิชาของฉัน', 'ตารางเรียน']) { await right(); await at(name); }
    // เปิดหน้าซ้อนอยู่ ปัดซ้ายไม่เปลี่ยนแท็บ
    await button(page, /คาบถัดไป/).click();
    await left();
    await expect(button(page, 'ย้อนกลับไปตารางเรียน')).toBeVisible();
  });

  test('ปัดปฏิทินเปลี่ยนเดือน หน้าข้างหลังไม่ขยับ', async ({ page }) => {
    const before = { ...sessions[0], id: 's0', onDate: '2026-11-20', startsAt: '2026-11-20T09:00:00+07:00', endsAt: '2026-11-20T12:00:00+07:00' };
    await start(page, { api: replies({ 'GET /leave-requests/mine': [leaveRequest('l1', 'pending'), leaveRequest('l2', 'approved', before)] }) });
    await tab(page, 'การลา').click();
    await button(page, 'ตัวกรอง').click();
    await expect(text(page, 'ธันวาคม 2569')).toBeVisible();
    // รอแผ่นเลื่อนขึ้นจนนิ่งก่อนวัดตำแหน่ง
    await button(page, /26 ธันวาคม.*1 ใบ/).hover();
    const box = (await button(page, /26 ธันวาคม.*1 ใบ/).boundingBox())!;
    await swipe(page, [120, box.y - 60], [300, box.y - 56]);
    await expect(text(page, 'พฤศจิกายน 2569')).toBeVisible();
    await swipe(page, [300, box.y - 60], [120, box.y - 56]);
    await expect(text(page, 'ธันวาคม 2569')).toBeVisible();
    await button(page, 'ปิด').click();
    await expect(page.getByRole('heading', { name: 'คำขอลาของฉัน' })).toBeVisible();
  });

  test('กดแท็บเดิมซ้ำเลื่อนขึ้นบนสุด', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 600 });
    await start(page);
    await tab(page, 'บัญชี').click();
    const title = page.getByRole('heading', { name: 'บัญชีของฉัน' });
    await expect(title).toBeInViewport();
    await page.mouse.move(200, 300);
    await page.mouse.wheel(0, 900);
    await expect(title).not.toBeInViewport();
    await tab(page, 'บัญชี').click();
    await expect(title).toBeInViewport();
  });
});

test.describe('ยื่นใบลา', () => {
  const read = { text: 'ใบรับรองแพทย์', reason: 'มีไข้สูง', documentDetails: { facility: 'คลินิกตัวอย่าง', documentDate: '2026-12-24', leaveStartDate: '2026-12-24', leaveEndDate: '2026-12-26' }, missingFields: [], nameCheck: 'match' };
  const fill = async (page: Parameters<typeof tab>[0]) => {
    await allowFiles(page);
    await tab(page, 'การลา').click();
    await button(page, 'ยื่นคำขอลา').click();
    await page.getByRole('combobox', { name: 'รายวิชา' }).click();
    await page.getByRole('radio', { name: /CE360/ }).click();
    await page.getByRole('combobox', { name: 'วันและคาบเรียน' }).click();
    await page.getByRole('radio', { name: /26 ธ\.ค\./ }).click();
    await attach(page);
  };

  test('อ่านหลักฐาน กรอกให้ ส่งแล้วขึ้นในรายการ', async ({ page }) => {
    let body = '';
    const api = await start(page, { api: replies({ 'POST /leave-requests/preview': read }) });
    api['POST /leave-requests'] = (route: Parameters<typeof json>[0]) => {
      body = route.request().postData() ?? '';
      api['GET /leave-requests/mine'] = [leaveRequest('l1', 'pending')];
      return json(route, { id: 'l1', status: 'pending', ocrStatus: 'pending' });
    };
    await fill(page);
    await expect(page.getByRole('textbox', { name: 'เหตุผลการลา' })).toHaveValue('มีไข้สูง');
    await button(page, 'ส่งคำขอลา').click();
    await expect(text(page, 'ส่งคำขอลาแล้ว')).toBeVisible();
    await expect(button(page, /วิศวกรรมซอฟต์แวร์.*รอตรวจ/)).toBeVisible();
    expect(body).toContain('s3');
    expect(body).toContain('"leaveEndDate":"2026-12-26"');
  });

  for (const [name, arrived] of [['ถึงแล้ว', true], ['ไม่ถึง', false]] as const) {
    test(`เน็ตหลุดหลังกดส่ง ใบลา${name}`, async ({ page }) => {
      const api = await start(page, { api: replies({ 'POST /leave-requests/preview': read }) });
      api['POST /leave-requests'] = (route: Parameters<typeof json>[0]) => {
        if (arrived) api['GET /leave-requests/mine'] = [leaveRequest('l1', 'pending')];
        return route.abort();
      };
      await fill(page);
      await button(page, 'ส่งคำขอลา').click();
      if (arrived) await expect(text(page, 'ส่งคำขอลาแล้ว')).toBeVisible();
      else {
        await expect(text(page, 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง')).toBeVisible();
        await expect(page.getByRole('textbox', { name: 'เหตุผลการลา' })).toHaveValue('มีไข้สูง');
      }
    });
  }

  test('คำขอเก่าที่ค้างแล้วล้มทีหลัง ไม่ขึ้นข้อผิดพลาดทับข้อมูลใหม่', async ({ page }) => {
    const api = await start(page, { api: replies({ 'POST /leave-requests/preview': read }) });
    await tab(page, 'การลา').click();
    await expect(text(page, 'ยังไม่มีคำขอลา')).toBeVisible();
    await tab(page, 'รายวิชา').click();
    await page.clock.fastForward(31_000);
    let drop = () => {};
    const stuck = new Promise<void>(resolve => {
      api['GET /leave-requests/mine'] = (route: Parameters<typeof json>[0]) => { drop = () => void route.abort(); resolve(); };
    });
    await tab(page, 'การลา').click();
    await stuck;
    // อ่านหลักฐานแล้วข้อมูลเดิมหมดอายุ กลับเข้ามาจึงโหลดใหม่
    api['GET /leave-requests/mine'] = [leaveRequest('l1', 'pending', sessions[0])];
    await fill(page);
    await expect(page.getByRole('textbox', { name: 'เหตุผลการลา' })).toHaveValue('มีไข้สูง');
    await tab(page, 'รายวิชา').click();
    const loaded = page.waitForResponse(response => response.url().endsWith('/leave-requests/mine'));
    await tab(page, 'การลา').click();
    await loaded;
    drop();
    await page.waitForTimeout(500);
    await expect(page.getByText('ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง')).toHaveCount(0);
  });

  test('ชื่อในหลักฐานไม่ตรงกับบัญชี ส่งไม่ได้', async ({ page }) => {
    await start(page, { api: replies({ 'POST /leave-requests/preview': { ...read, nameCheck: 'mismatch' } }) });
    await fill(page);
    await expect(text(page, /ส่งไม่ได้ เพราะชื่อในหลักฐานไม่ตรงกับบัญชี/)).toBeVisible();
    await expect(button(page, 'ส่งคำขอลา')).toBeDisabled();
  });

  test('อ่านหลักฐานไม่ได้ กรอกเหตุผลเองแล้วส่งได้', async ({ page }) => {
    await start(page, { api: replies({ 'POST /leave-requests/preview': fail(503, 'OCR_UNAVAILABLE', 'อ่านหลักฐานไม่ได้ตอนนี้'), 'POST /leave-requests': { id: 'l1', status: 'pending', ocrStatus: 'pending' } }) });
    await fill(page);
    await expect(text(page, /กรอกเหตุผลและส่งให้อาจารย์ตรวจเองได้/)).toBeVisible();
    await page.getByRole('textbox', { name: 'เหตุผลการลา' }).fill('ท้องเสีย');
    await button(page, 'ส่งคำขอลา').click();
    await expect(text(page, 'ส่งคำขอลาแล้ว')).toBeVisible();
  });

  test('ออกไปหน้าอื่นแล้วกลับมา ที่กรอกไว้ยังอยู่', async ({ page }) => {
    await start(page, { api: replies({ 'POST /leave-requests/preview': read }) });
    await fill(page);
    await expect(page.getByRole('textbox', { name: 'เหตุผลการลา' })).toHaveValue('มีไข้สูง');
    await button(page, 'ย้อนกลับไปการลา').click();
    await tab(page, 'บัญชี').click();
    await tab(page, 'การลา').click();
    await button(page, 'กรอกคำขอลาต่อ').click();
    await expect(page.getByRole('textbox', { name: 'เหตุผลการลา' })).toHaveValue('มีไข้สูง');
  });
});

test.describe('เข้าและออกจากระบบ', () => {
  test('เปิดแอปตอนไม่มีเน็ตและ token หมดอายุ ไม่เด้งไปหน้าเข้าสู่ระบบ มีเน็ตแล้วใช้ต่อได้', async ({ page }) => {
    test.setTimeout(90_000);
    const api = await start(page, { tokenExpired: true, api: replies({ auth: offline }) });
    // ตัวต่ออายุ token ลองซ้ำอยู่ราวครึ่งนาทีก่อนยอมแพ้
    for (let index = 0; index < 8; index++) { await page.clock.fastForward(10_000); await page.waitForTimeout(150); }
    await expect(button(page, 'ลองใหม่')).toBeVisible();
    await expect(button(page, 'เข้าสู่ระบบด้วย Google')).toHaveCount(0);
    api.auth = (route: Parameters<typeof json>[0]) => raw(route, { access_token: 'd.e.f', refresh_token: 'next', expires_in: 3600, token_type: 'bearer', user: { id: 'u1', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' } });
    await page.clock.fastForward('02:00');
    await button(page, 'ลองใหม่').click();
    await expect(tab(page, 'ตารางเรียน')).toBeVisible();
  });

  test('เน็ตหลุดในหน้ารายวิชา บอกครั้งเดียว ข้อมูลเดิมยังอยู่ ลองใหม่แล้วหาย', async ({ page }) => {
    const api = await start(page);
    await tab(page, 'รายวิชา').click();
    await expect(button(page, /CE360/)).toBeVisible();
    await tab(page, 'การลา').click();
    const paths = ['GET /me/studies', 'GET /me/timetable', 'GET /me/reports/attendance'];
    const before = paths.map(path => api[path]);
    for (const path of paths) api[path] = offline;
    await page.clock.fastForward(31_000);
    await tab(page, 'รายวิชา').click();
    await expect(text(page, 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง')).toBeVisible();
    await page.waitForTimeout(300);
    const retry = page.getByRole('button', { name: 'ลองใหม่' }).filter({ visible: true });
    await expect(retry).toHaveCount(1);
    await expect(button(page, /CE360/)).toBeVisible();
    paths.forEach((path, index) => { api[path] = before[index]; });
    await retry.click();
    await expect(retry).toHaveCount(0);
  });

  test('หมดสิทธิ์ระหว่างใช้ กลับหน้าเข้าสู่ระบบพร้อมเหตุผล', async ({ page }) => {
    const api = await start(page);
    await expect(button(page, /คาบถัดไป/)).toBeVisible();
    api['GET /leave-requests/mine'] = fail(401, 'UNAUTHORIZED', 'กรุณาเข้าสู่ระบบใหม่');
    await tab(page, 'การลา').click();
    await expect(text(page, 'กรุณาเข้าสู่ระบบใหม่')).toBeVisible();
    await expect(button(page, 'เข้าสู่ระบบด้วย Google')).toBeVisible();
  });

  test('ออกจากระบบแล้วไม่เหลือข้อมูลเข้าสู่ระบบในเครื่อง', async ({ page }) => {
    await start(page);
    await tab(page, 'บัญชี').click();
    await button(page, 'ออกจากระบบ').click();
    await expect(button(page, 'เข้าสู่ระบบด้วย Google')).toBeVisible();
    await expect(tab(page, 'บัญชี')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('sb-127-auth-token'))).toBeNull();
  });

  test('ไม่ยินยอมก็ใช้แอปได้ แล้วกลับมาลงทะเบียนใบหน้าทีหลังได้', async ({ page }) => {
    await start(page, { api: replies({ 'GET /me': { id: 'u1', email: 'student@example.test', fullName: null, role: 'student', studentId: '60000001', pdpaConsentAt: null, identityVerifiedAt: null }, 'GET /me/face': { done: [], complete: false, verified: false } }) });
    await button(page, 'ไม่ยินยอม').click();
    await button(page, 'เข้าใช้งานแอป').click();
    await expect(button(page, /คาบถัดไป/)).toBeVisible();
    await button(page, 'ลงทะเบียนใบหน้า').click();
    await expect(button(page, 'ยินยอม')).toBeVisible();
  });

  test('บัญชีที่ไม่มีรหัสนักศึกษา บอกให้ใช้เว็บ', async ({ page }) => {
    await start(page, { api: replies({ 'GET /me': { id: 'u1', email: 't@example.test', fullName: 'อาจารย์ ตัวอย่าง', role: 'teacher', studentId: null, pdpaConsentAt: null, identityVerifiedAt: null } }) });
    await expect(text(page, /ผ่านเว็บไซต์ ClassPing/)).toBeVisible();
    await expect(tab(page, 'ตารางเรียน')).toHaveCount(0);
  });
});

test('เปลี่ยนภาษาแล้วเปิดใหม่ยังเป็นภาษาเดิม', async ({ page }) => {
  await start(page, { lang: 'en' });
  await expect(tab(page, 'Schedule')).toBeVisible();
  await page.reload();
  await expect(tab(page, 'Schedule')).toBeVisible();
});

test('เปลี่ยนโหมดและภาษาแบบมีการเคลื่อนไหว กดรัวแล้วได้ค่าสุดท้ายที่กด', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await start(page);
  await tab(page, 'บัญชี').click();
  const mode = page.getByRole('switch', { name: /โหมดมืด|Dark mode|深色模式/ });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('classping-preferences') ?? '{}'));
  await mode.click();
  await expect.poll(saved).toMatchObject({ scheme: 'dark' });
  await expect(text(page, 'โหมดมืด')).toHaveCSS('color', 'rgb(238, 243, 251)');
  await page.waitForTimeout(500);
  // กดกลับไปกลับมาก่อนวงแผ่เต็มจอ
  await mode.click();
  await mode.click();
  await page.waitForTimeout(1000);
  expect(await saved()).toMatchObject({ scheme: 'dark' });
  await mode.click();
  await expect.poll(saved).toMatchObject({ scheme: 'light' });
  await page.getByRole('radio', { name: 'English' }).click();
  await page.getByRole('radio', { name: '中文' }).click();
  await expect.poll(saved).toMatchObject({ lang: 'zh' });
  await expect(tab(page, '账号')).toBeVisible();
});

test('ชื่อ คณะ และสาขาในหน้าบัญชีเปลี่ยนตามภาษา', async ({ page }) => {
  await start(page, { api: replies({ 'GET /me': {
    id: 'u1', email: 'student@example.test', fullName: 'นักศึกษา ตัวอย่าง', googleName: 'Student Example', role: 'student', studentId: '60000001',
    pdpaConsentAt: '2026-01-01', identityVerifiedAt: '2026-01-01', faculty: 'วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี', major: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์',
  } }) });
  await tab(page, 'บัญชี').click();
  await expect(text(page, 'นักศึกษา ตัวอย่าง')).toBeVisible();
  await expect(text(page, 'วิศวกรรมคอมพิวเตอร์')).toBeVisible();
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(text(page, 'Student Example')).toBeVisible();
  await expect(text(page, 'College of Engineering and Technology')).toBeVisible();
  await expect(text(page, 'Computer Engineering')).toBeVisible();
  await page.getByRole('radio', { name: 'ไทย' }).click();
  await expect(text(page, 'วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี')).toBeVisible();
});

test('จัดการตาราง ลบแล้ววิชาจากตารางหายจากทุกหน้า', async ({ page }) => {
  page.on('dialog', dialog => void dialog.accept());
  const api = await start(page);
  api['DELETE /me/timetable'] = (route: Parameters<typeof json>[0]) => { api['GET /me/timetable'] = null; return json(route, null); };
  await tab(page, 'รายวิชา').click();
  await expect(button(page, /GE101/)).toBeVisible();
  await tab(page, 'บัญชี').click();
  await button(page, 'จัดการตารางเรียน').click();
  await expect(text(page, timetable.identity.fullName)).toBeVisible();
  await button(page, 'ลบตารางเรียน').click();
  await expect(button(page, 'อัปโหลดตารางเรียน')).toBeVisible();
  await tab(page, 'รายวิชา').click();
  await expect(button(page, /CE360/)).toBeVisible();
  await expect(button(page, /GE101/)).toHaveCount(0);
});

test.describe('อัปโหลดตารางเรียน', () => {
  const upload = async (page: Parameters<typeof tab>[0]) => {
    await allowFiles(page);
    await button(page, 'อัปโหลดตารางเรียน').click();
    await expect(text(page, 'รูปภาพหรือ PDF ไม่เกิน 10 MB')).toBeVisible();
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'อัปโหลดตารางเรียน').click();
    await (await chooser).setFiles({ name: 'ตาราง.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  };
  const empty = { 'GET /me/studies': { from: '2026-12-20', to: '2026-12-30', courses: [], sessions: [] }, 'GET /me/timetable': null };
  const draft = { identity: timetable.identity, ownershipProof: 'proof', rows: timetable.rows, matches: [{ status: 'unmatched', message: 'ยังไม่พบรายวิชานี้ในระบบ', course: null }], warnings: [] };

  test('อ่านแล้วบันทึกให้ คาบขึ้นในตารางเรียนทันที', async ({ page }) => {
    const api = await start(page, { api: replies(empty) });
    api['POST /me/timetable/preview'] = (route: Parameters<typeof json>[0]) => { api['GET /me/timetable'] = timetable; return json(route, { ...draft, savedTimetable: timetable, saveError: null }); };
    await upload(page);
    await expect(text(page, 'ภาษาอังกฤษ')).toBeVisible();
    await expect(text(page, /บันทึกแล้ว เก็บถึง 1 พ\.ค\. 2570/)).toBeVisible();
    await button(page, 'ย้อนกลับไปตารางเรียน').click();
    await expect(button(page, /คาบถัดไป.*วันศุกร์ที่ 25 ธันวาคม.*GE101/)).toBeVisible();
  });

  test('เน็ตหลุดระหว่างอ่าน แต่เซิร์ฟเวอร์บันทึกไว้แล้ว ขึ้นตารางที่บันทึก', async ({ page }) => {
    const api = await start(page, { api: replies(empty) });
    api['POST /me/timetable/preview'] = (route: Parameters<typeof json>[0]) => { api['GET /me/timetable'] = timetable; return route.abort(); };
    await upload(page);
    await expect(text(page, /บันทึกแล้ว/)).toBeVisible();
    await expect(page.getByText('ต่อเซิร์ฟเวอร์ไม่ได้')).toHaveCount(0);
  });

  test('เลขนักศึกษาในเอกสารไม่ตรง บอกเหตุผลและเลือกไฟล์ใหม่ได้', async ({ page }) => {
    await start(page, { api: replies({ ...empty, 'POST /me/timetable/preview': fail(403, 'TIMETABLE_NOT_YOURS', 'เลขนักศึกษาในตารางไม่ตรงกับบัญชีนี้') }) });
    await upload(page);
    await expect(text(page, 'เลขนักศึกษาในตารางไม่ตรงกับบัญชีนี้')).toBeVisible();
    await expect(button(page, 'อัปโหลดตารางเรียน')).toBeEnabled();
  });

  test('แก้แล้วเวลาผิดบันทึกไม่ได้ กดยกเลิกแล้วกลับเป็นของเดิม', async ({ page }) => {
    let saved = 0;
    const api = await start(page);
    api['PUT /me/timetable'] = (route: Parameters<typeof json>[0]) => { saved++; return json(route, timetable); };
    await tab(page, 'บัญชี').click();
    await button(page, 'จัดการตารางเรียน').click();
    await button(page, 'แก้ไข').click();
    await button(page, 'แก้ไขวิชา GE101').click();
    await page.getByRole('textbox', { name: /เวลาเริ่มเรียน/ }).fill('16:00');
    await button(page, 'บันทึก').click();
    await expect(text(page, /กรุณาตรวจข้อมูลทั้ง 7 รายการของวิชา GE101/)).toBeVisible();
    expect(saved).toBe(0);
    await button(page, 'ยกเลิก').click();
    await expect(text(page, /13:00–15:00/)).toBeVisible();
  });
});
