import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { allowFiles, attach, button, courses, fail, history, json, leaveRequest, NOW, offline, pass, raw, replies, sessions, start, tab, text, timetable } from './app';

const joined = { id: 'g1', code: 'ge 101', name: 'ภาษาอังกฤษ', section: '2' };
const joinedStudies = { from: '2026-12-20', to: '2026-12-30', courses: [...courses, joined], sessions };
const joinedReport = { 'GET /me/reports/attendance/g1': { student: { counts: { present: 0, late: 0, absent: 0, leave: 0, pending: 0, total: 0 }, attendanceRate: 0, sessions: [] } } };

test.describe('เปิดแอปตอนเข้าสู่ระบบไว้แล้ว', () => {
  for (const [device, size] of [['มือถือ', { width: 393, height: 852 }], ['แท็บเล็ต', { width: 1024, height: 768 }]] as const) {
    test(`${device} ระหว่างรอบัญชีเห็นโครงหน้าตารางเรียน ไม่มีโลโก้ ข้อมูลมาแล้วไม่มีอะไรขยับ`, async ({ page }) => {
      await page.setViewportSize(size);
      let arrive = () => {};
      const account = new Promise<void>(done => { arrive = done; });
      const ready = replies();
      await start(page, { api: { ...ready, 'GET /me': async (route: Route) => { await account; await json(route, ready['GET /me']); }, 'GET /me/studies': () => {}, 'GET /me/reports/attendance': () => {} } });
      const places = () => page.evaluate(() => {
        const at = (item?: Element | null) => { const box = item?.getBoundingClientRect(); return box && [box.x, box.y, box.width, box.height].map(Math.round); };
        const words = (value: string) => [...document.querySelectorAll('[dir=auto]')].find(item => item.textContent === value && item.getClientRects().length);
        return { title: at(words('ตารางเรียน')), today: at(words('วันนี้')), menu: [...document.querySelectorAll('[role=tablist]')].map(at), loading: at([...document.querySelectorAll('[role=progressbar]')].pop()) };
      });
      const loading = page.getByRole('progressbar', { name: 'กำลังโหลดคาบเรียน' });
      await expect(loading).toHaveCount(1);
      await page.clock.runFor(1000);
      const before = await places();
      expect(before.title).toBeTruthy();
      expect(before.menu).toHaveLength(2);
      expect(await page.locator('img').count()).toBe(0);
      // ของในโครงยังกดไม่ได้ และโปรแกรมอ่านจอไม่อ่านเป็นปุ่ม
      await expect(page.getByRole('tab')).toHaveCount(0);
      arrive();
      await expect(tab(page, 'รายวิชา')).toBeVisible();
      await page.clock.runFor(1000);
      expect(await places()).toEqual(before);
    });
  }
});

test.describe('เตรียมข้อมูลตอนเข้าแอป', () => {
  const PATHS = ['/me/studies', '/me/timetable', '/me/reports/attendance', '/leave-requests/sessions', '/leave-requests/mine'];

  test('โหลดทุกแท็บรอไว้ครั้งเดียว เน็ตหลุดแล้วเปิดแท็บไหนก็ยังมีข้อมูล', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', request => { if (request.method() === 'GET' && request.url().includes(':3213')) asked.push(new URL(request.url()).pathname.replace(/^\/api/, '')); });
    const api = await start(page, { api: replies({ 'GET /leave-requests/mine': [leaveRequest('l1', 'pending')] }) });
    await expect.poll(() => PATHS.filter(path => !asked.includes(path))).toEqual([]);
    await expect(page.getByText('รายวิชาทั้งหมด')).toBeAttached();
    expect(PATHS.map(path => asked.filter(item => item === path).length)).toEqual(PATHS.map(() => 1));
    // รายละเอียดวิชายังไม่โหลดจนกว่าจะเปิด
    expect(asked.filter(path => path.startsWith('/me/reports/attendance/'))).toEqual([]);
    for (const path of PATHS) api[`GET ${path}`] = offline;
    await tab(page, 'การลา').click();
    await expect(text(page, 'รอตรวจ')).toBeVisible();
    await tab(page, 'รายวิชา').click();
    await expect(button(page, /CE360/)).toBeVisible();
    await expect(page.getByRole('alert').filter({ visible: true })).toHaveCount(0);
  });

  test('เตรียมหน้าหนึ่งไม่ได้ หน้าอื่นยังพร้อม และหน้านั้นโหลดเองตอนเปิด', async ({ page }) => {
    const api = await start(page, { api: replies({ 'GET /leave-requests/mine': fail(503, 'DB_UNAVAILABLE', 'x') }) });
    await expect(page.getByText('รายวิชาทั้งหมด')).toBeAttached();
    await expect(button(page, /คาบถัดไป/)).toBeVisible();
    api['GET /leave-requests/mine'] = [leaveRequest('l1', 'pending')];
    await tab(page, 'การลา').click();
    await expect(text(page, 'รอตรวจ')).toBeVisible();
  });
});

test.describe('ตารางเรียน', () => {
  test('เห็นคาบถัดไป กดดูวิชา แล้วย้อนกลับมาที่เดิม', async ({ page }) => {
    await start(page);
    await button(page, /คาบถัดไป.*อีก 25 นาที.*09:00–12:00/).click();
    await expect(text(page, 'ประวัติเข้าเรียน')).toBeVisible();
    await button(page, 'ย้อนกลับ').click();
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
    await expect(text(page, 'ยังโหลดตารางเรียนไม่ได้ ลองใหม่')).toBeVisible();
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

test.describe('ผลเช็กชื่อขึ้นเอง', () => {
  const result = { status: 'present', firstSeenAt: '2026-12-24T09:02:00+07:00' };
  const checkedIn = (attendance: object = result) => ({ from: '2026-12-20', to: '2026-12-30', courses, sessions: [{ ...sessions[0], attendance }, ...sessions.slice(1)] });
  // นับว่าแต่ละหน้าถามเซิร์ฟเวอร์กี่ครั้ง
  const counted = (api: Record<string, unknown>, key: string, reply: unknown) => {
    const seen = { count: 0 };
    api[key] = (route: Parameters<typeof json>[0]) => { seen.count++; return json(route, reply); };
    return seen;
  };

  test('กล้องเช็กชื่อแล้ว หน้าแรกขึ้นผลพร้อมเวลา จากนั้นไม่ถามเซิร์ฟเวอร์อีก', async ({ page }) => {
    const api = await start(page);
    await expect(button(page, /คาบถัดไป/)).toBeVisible();
    await page.clock.fastForward('26:00');
    await expect(button(page, /กำลังเรียน/)).toBeVisible();
    await expect(button(page, /มาเรียน/)).toHaveCount(0);
    const asked = counted(api, 'GET /me/studies', checkedIn());
    const report = counted(api, 'GET /me/reports/attendance', api['GET /me/reports/attendance']);
    await pass(page, 61_000);
    await expect(button(page, /กำลังเรียน.*มาเรียน 09:02/)).toBeVisible();
    await expect.poll(() => report.count).toBe(1);
    await page.waitForTimeout(100);
    const [studies, reports] = [asked.count, report.count];
    await pass(page, 180_000);
    await page.waitForTimeout(100);
    expect([asked.count, report.count]).toEqual([studies, reports]);
  });

  test('เปิดหน้าวิชาค้างไว้ ประวัติขึ้นผลเอง', async ({ page }) => {
    const pending = { ...history[0], sessionId: 's1', onDate: '2026-12-24', startsAt: sessions[0].startsAt, endsAt: sessions[0].endsAt, status: 'unrecorded' };
    const reportOf = (status: string) => ({ student: { counts: { present: 8, late: 2, absent: 1, leave: 1, pending: 0, total: 12 }, attendanceRate: 91.7, outOfRoomSeconds: 0, sessions: [{ ...pending, status }, ...history] } });
    const api = await start(page, { api: replies({ 'GET /me/reports/attendance/c1': reportOf('unrecorded') }) });
    await expect(button(page, /คาบถัดไป/)).toBeVisible();
    await page.clock.fastForward('26:00');
    await button(page, /กำลังเรียน/).click();
    await expect(button(page, /24 ธ\.ค\..*ยังไม่มีผล/)).toBeVisible();
    api['GET /me/studies'] = checkedIn();
    api['GET /me/reports/attendance/c1'] = reportOf('present');
    await pass(page, 61_000);
    await expect(button(page, /24 ธ\.ค\..*มาเรียน/)).toBeVisible();
  });

  test('ไม่มีคาบที่รอผล ไม่ถามเซิร์ฟเวอร์ซ้ำ', async ({ page }) => {
    const api = await start(page);
    await expect(button(page, /คาบถัดไป/)).toBeVisible();
    const asked = counted(api, 'GET /me/studies', api['GET /me/studies']);
    const leaves = counted(api, 'GET /leave-requests/mine', []);
    await pass(page, 180_000);
    await page.waitForTimeout(100);
    expect([asked.count, leaves.count]).toEqual([0, 0]);
  });

  test('อาจารย์ตรวจใบลาแล้ว สถานะเปลี่ยนเองโดยไม่ต้องดึงลง', async ({ page }) => {
    const api = await start(page, { api: replies({ 'GET /leave-requests/mine': [leaveRequest('l1', 'pending')] }) });
    await tab(page, 'การลา').click();
    await expect(button(page, /CE360.*รอตรวจ/)).toBeVisible();
    api['GET /leave-requests/mine'] = [leaveRequest('l1', 'approved')];
    await pass(page, 61_000);
    await expect(button(page, /CE360.*อนุมัติแล้ว/)).toBeVisible();
  });

  test('คาบที่ผ่านไปแล้วบอกผลและเวลาที่เช็กชื่อ', async ({ page }) => {
    await start(page, { api: replies({ 'GET /me/studies': checkedIn({ status: 'late', firstSeenAt: '2026-12-24T09:20:00+07:00' }) }) });
    await expect(button(page, /09:00–12:00/)).toBeVisible();
    await page.clock.fastForward('04:00:00');
    await expect(button(page, /09:00–12:00.*มาสาย 09:20/)).toBeVisible();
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
    await expect(text(page, 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่')).toBeVisible();
    await expect(page.getByText('ไม่พบรายวิชา').filter({ visible: true })).toHaveCount(0);
    api['GET /me/studies'] = joinedStudies;
    await button(page, 'ลองใหม่').click();
    await expect(text(page, 'ประวัติเข้าเรียน')).toBeVisible();
  });

  test('เข้าร่วมจากหน้าอื่นไปแล้ว หน้าที่เปิดค้างเปลี่ยนเป็นวิชาจริง', async ({ page }) => {
    // จอกว้างมีเมนูข้างให้สลับแท็บได้ทั้งที่เปิดรายวิชาค้างไว้
    await page.setViewportSize({ width: 1024, height: 1000 });
    const api = await start(page, { api: replies(joinedReport) });
    await openCourse(page);
    await tab(page, 'บัญชี').click();
    api['GET /me/studies'] = joinedStudies;
    await page.clock.fastForward('01:00');
    await tab(page, 'รายวิชา').click();
    await expect(text(page, 'ประวัติเข้าเรียน')).toBeVisible();
    await expect(page.getByText('ไม่พบรายวิชา').filter({ visible: true })).toHaveCount(0);
  });

  test('เปลี่ยนเป็นวิชาจริงตอนหน้ายังเลื่อนเข้ามา หน้าเลื่อนต่อไม่กระโดด', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const api = await start(page, { api: replies(joinedReport) });
    await tab(page, 'รายวิชา').click();
    await expect(button(page, /GE101/)).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(600);
    let arrive = () => {};
    const waiting = new Promise<void>(resolve => { arrive = resolve; });
    api['GET /me/studies'] = async (route: Route) => { await waiting; return json(route, joinedStudies); };
    // เดินเวลาเองทีละเฟรม เครื่องช้าหรือเร็วได้ผลเท่ากัน
    await page.clock.pauseAt(Date.parse(NOW) + 120_000);
    await button(page, /GE101/).click();
    const back = button(page, 'ย้อนกลับ');
    const places: number[] = [];
    for (let frame = 0; frame < 60; frame += 1) {
      if (frame === 5) { arrive(); await expect(text(page, 'ประวัติเข้าเรียน')).toBeVisible(); }
      places.push((await back.boundingBox())!.x);
      await page.clock.runFor(16);
    }
    expect(places[5], 'วิชาจริงมาตอนหน้ายังเลื่อนอยู่').toBeGreaterThan(40);
    const jumps = places.slice(1).map((x, index) => places[index] - x);
    expect(Math.max(...jumps), `${places.map(Math.round)}`).toBeLessThan(120);
    expect(places[places.length - 1]).toBeLessThan(20);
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
  // คาบแรกไม่มีรายละเอียดเพิ่ม จึงไม่ใช่ปุ่มให้กด
  const [plain, ...rest] = history;
  api['GET /me/reports/attendance/c1'] = { student: { ...student, sessions: [{ ...plain, roomName: null }, ...rest, later] } };
  await start(page, { api });
  await tab(page, 'รายวิชา').click();
  await button(page, /CE360/).click();
  const rows = page.getByLabel(/09:00–12:00, (มาเรียน|มาสาย|ขาด)/).filter({ visible: true });
  await expect(rows).toHaveCount(history.length);
  await expect(page.getByRole('button', { name: /09:00–12:00, (มาเรียน|มาสาย|ขาด)/ })).toHaveCount(rest.length);
  await expect(page.getByLabel(/ยังไม่มีผล/)).toHaveCount(0);
  await expect(text(page, 'คาบถัดไป')).toBeVisible();
  await expect(text(page, 'พ. 30 ธ.ค., 09:00–12:00')).toBeVisible();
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
  // แตะสองวันได้ทั้งช่วง แตะวันหลังก่อนก็ได้
  await button(page, 'ตัวกรอง').click();
  await button(page, /12 ธันวาคม.*1 คาบ/).click();
  await expect(text(page, '12 ธ.ค. 2569, แตะอีกวันเพื่อเลือกเป็นช่วง')).toBeVisible();
  await button(page, /11 ธันวาคม.*1 คาบ/).click();
  await button(page, 'ดู 2 คาบ').click();
  await expect(rows).toHaveCount(2);
  await button(page, 'เลิกกรอง 11–12 ธ.ค. 2569').click();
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
    for (const [name, at] of [['รายวิชา', 'ย้อนกลับ'], ['ตารางเรียน', 'ย้อนกลับ']]) {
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
      await expect(button(page, 'ย้อนกลับ')).toBeVisible();
      await page.waitForTimeout(500);
      await page.mouse.move(6, 500);
      await page.mouse.down();
      // เลยครึ่งจอ ไม่ต้องอาศัยความเร็วนิ้ว
      await page.mouse.move(260, 505, { steps: 8 });
      if (!round) await page.screenshot({ path: test.info().outputPath('mid.png') });
      await page.mouse.up();
      await expect(button(page, 'ย้อนกลับ')).toHaveCount(0);
      await expect(button(page, /คาบถัดไป/)).toBeInViewport({ ratio: 1 });
    }
    expect(errors).toEqual([]);
  });

  test('ปัดย้อนจากฟอร์มใบลา กลับเข้าไปแล้วเริ่มใหม่จากบนสุด', async ({ page }) => {
    await start(page);
    await tab(page, 'การลา').click();
    await button(page, 'ยื่นคำขอลา').click();
    const reason = page.getByRole('textbox', { name: 'เหตุผลการลา' });
    await reason.fill('มีไข้สูง');
    await expect(reason).toBeFocused();
    await swipe(page, [6, 1000], [300, 1000]);
    await expect(reason).toHaveCount(0);
    await button(page, 'ยื่นคำขอลา').click();
    await expect(reason).toHaveValue('');
    await expect(reason).not.toBeFocused();
    await expect(text(page, 'เลือกได้หลายคาบ แนบหลักฐานครั้งเดียว')).toBeInViewport();
  });

  for (const motion of ['reduce', 'no-preference'] as const) test(`ลากแถบวันที่ตามนิ้ว ปล่อยตรงวันไหนได้วันนั้น (${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await start(page);
    const day = (date: string) => page.getByRole('tab', { name: new RegExp(`ที่ ${date} ธันวาคม`) });
    const middle = async (date: string): Promise<[number, number]> => { const box = (await day(date).boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2]; };
    const picked = (date: string) => expect(page.getByText(new RegExp(`ที่ ${date} ธันวาคม`)).filter({ visible: true }).first()).toBeVisible();
    await picked('24');
    // กดได้แปลว่าหยดน้ำตอนเปิดแอปเล่นจบแล้ว
    await day('24').click();
    await page.waitForTimeout(100);
    // นิ้วไปขวา วันที่ก็ไปขวา
    await swipe(page, await middle('24'), await middle('26'));
    await picked('26');
    await swipe(page, await middle('26'), await middle('21'));
    await picked('21');
    // เริ่มลากจากวันอื่นที่ไม่ได้เลือกอยู่ และลากเลยขอบแถบ
    const [, y] = await middle('22');
    await swipe(page, await middle('22'), [389, y]);
    await picked('26');
    // ระหว่างลากยังไม่เปลี่ยน ลากกลับมาที่เดิมก็ไม่เปลี่ยน
    await page.mouse.move(...await middle('26'));
    await page.mouse.down();
    await page.mouse.move(...await middle('23'), { steps: 8 });
    await picked('26');
    await page.mouse.move(...await middle('26'), { steps: 8 });
    await page.mouse.up();
    await picked('26');
    // ไม่ได้พาไปแท็บข้างๆ และยังกดได้ตามเดิม
    await page.waitForTimeout(500);
    await expect(day('26')).toBeInViewport();
    await day('25').click();
    await picked('25');
    // เลื่อนขึ้นลงไม่ใช่การเปลี่ยนวัน
    const [x] = await middle('25');
    await swipe(page, [x, y], [x - 30, y - 200]);
    await picked('25');
  });

  test('ลากแถบภาษาเปลี่ยนภาษาตอนปล่อยนิ้ว', async ({ page }) => {
    await start(page);
    await tab(page, 'บัญชี').click();
    const option = (name: string) => page.getByRole('radio', { name });
    const middle = async (name: string): Promise<[number, number]> => { const box = (await option(name).boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2]; };
    await swipe(page, await middle('ไทย'), await middle('中文'));
    await expect(tab(page, '账号')).toBeVisible();
    await expect(option('中文')).toBeInViewport();
    await swipe(page, await middle('中文'), await middle('English'));
    await expect(tab(page, 'Account')).toBeVisible();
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
    await expect(button(page, 'ย้อนกลับ')).toBeVisible();
  });

  // ระยะที่หัวข้อหน้านี้ถูกเลื่อนไปรวมทุกชั้น
  const shift = (page: Page, name: string) => page.getByRole('heading', { name, exact: true }).evaluate(node => {
    let x = 0;
    for (let at: Element | null = node; at; at = at.parentElement) x += new DOMMatrix(getComputedStyle(at).transform).m41;
    return x;
  });

  for (const motion of ['reduce', 'no-preference'] as const) test(`สุดแท็บแล้วปัดซ้ำ หน้าไม่ขยับเลย (${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await start(page);
    for (const [name, title, out, other] of [['ตารางเรียน', 'ตารางเรียน', 1, 'รายวิชาของฉัน'], ['บัญชี', 'บัญชีของฉัน', -1, 'การลา']] as const) {
      await tab(page, name).click();
      await page.waitForTimeout(500);
      const y = 1200;
      const x = out > 0 ? 100 : 300;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let step = 1; step <= 10; step += 1) {
        await page.mouse.move(x + out * step * 20, y + step);
        expect(await shift(page, title)).toBe(0);
      }
      // ปล่อยตอนนิ้วยังเร็ว หน้าต้องไม่ไหลต่อ
      await page.mouse.up();
      for (let frame = 0; frame < 10; frame += 1) {
        expect(await shift(page, title)).toBe(0);
        await page.waitForTimeout(20);
      }
      // ลากออกแล้วย้อนกลับเข้ามาในการแตะเดียว ไปแท็บข้างๆ ได้
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + out * 60, y, { steps: 4 });
      expect(await shift(page, title)).toBe(0);
      await page.mouse.move(x - out * 90, y, { steps: 8 });
      expect(await shift(page, title) * out).toBeLessThan(-50);
      await page.mouse.move(x + out * 200, y, { steps: 8 });
      expect(await shift(page, title)).toBe(0);
      await page.waitForTimeout(150);
      await page.mouse.up();
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeInViewport({ ratio: 1 });
      // ปัดเข้าด้านในยังเปลี่ยนแท็บ
      await swipe(page, [out > 0 ? 340 : 60, y], [out > 0 ? 60 : 340, y + 8]);
      await expect(page.getByRole('heading', { name: other, exact: true })).toBeInViewport({ ratio: 1 });
    }
  });

  test('แถบล่างมีแค่ไอคอน แต่ยังอ่านชื่อแท็บได้', async ({ page }) => {
    await start(page);
    for (const name of ['ตารางเรียน', 'รายวิชา', 'การลา', 'บัญชี']) {
      await expect(tab(page, name)).toBeVisible();
      await expect(tab(page, name).getByText(name)).toHaveCount(0);
    }
  });

  test('หน้าแรกของแต่ละแท็บใช้ชื่อหน้าเป็นหัว หน้าซ้อนมีลูกศรกับชื่อหน้าและไม่มีเมนูล่าง', async ({ page }) => {
    await start(page);
    const top = async (name: string) => (await page.getByRole('heading', { name, exact: true }).boundingBox())!.y;
    const roots = [['ตารางเรียน', 'ตารางเรียน', /คาบถัดไป/, 'วิศวกรรมซอฟต์แวร์'], ['รายวิชา', 'รายวิชาของฉัน', /CE360/, 'วิศวกรรมซอฟต์แวร์'], ['การลา', 'การลา', 'ยื่นคำขอลา', 'ยื่นคำขอลา'], ['บัญชี', 'บัญชีของฉัน', 'จัดการตารางเรียน', 'จัดการตารางเรียน']] as const;
    for (const [name, title, into, inner] of roots) {
      await tab(page, name).click();
      await expect.poll(() => top(title)).toBeLessThan(30);
      await expect(page.getByText('ClassPing', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^ย้อนกลับ/ }).filter({ visible: true })).toHaveCount(0);
      await button(page, into).click();
      const back = button(page, 'ย้อนกลับ');
      await expect(back).toHaveText('');
      const row = (await back.boundingBox())!;
      const heading = (await page.getByRole('heading', { name: inner, exact: true }).first().boundingBox())!;
      expect(row.y).toBeLessThan(10);
      // ชื่อหน้าอยู่แถวเดียวกัน ชิดซ้ายต่อจากลูกศร
      expect(heading.y).toBeLessThan(row.y + row.height);
      expect(heading.x).toBeGreaterThanOrEqual(row.x + row.width - 1);
      expect(heading.x).toBeLessThan(70);
      await expect(page.getByRole('tab')).toHaveCount(0);
      await expect(page.getByRole('tablist', { includeHidden: true }).last()).not.toBeInViewport();
      await back.click();
      await expect(back).toHaveCount(0);
      await expect.poll(() => top(title)).toBeLessThan(30);
    }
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
    // เลื่อนขึ้นนิดเดียวเมนูกลับมา แล้วกดได้
    await page.mouse.wheel(0, -20);
    await tab(page, 'บัญชี').click();
    await expect(title).toBeInViewport();
  });

  for (const motion of ['reduce', 'no-preference'] as const) test(`เลื่อนลงเมนูล่างซ่อนพ้นจอ เลื่อนขึ้นกลับมา (${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await page.setViewportSize({ width: 393, height: 600 });
    await start(page);
    const bar = page.getByRole('tablist', { includeHidden: true }).last();
    const top = async () => (await bar.boundingBox())!.y;
    const scroll = async (by: number) => { await page.mouse.move(200, 300); await page.mouse.wheel(0, by); };
    const hidden = async () => {
      await expect.poll(top).toBeGreaterThanOrEqual(600);
      // ซ่อนแล้วโปรแกรมอ่านหน้าจอต้องไม่เจอ
      await expect(page.getByRole('tab', { name: 'บัญชี', exact: true })).toHaveCount(0);
    };
    const shown = async () => {
      await expect(bar).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('tab', { name: 'บัญชี', exact: true })).toHaveCount(1);
    };
    await button(page, /คาบถัดไป/).waitFor();
    await shown();
    const rest = await top();
    await scroll(250);
    await hidden();
    await scroll(-40);
    await shown();
    await expect.poll(top).toBeCloseTo(rest, 1);
    // หน้าซ้อนทับเมนูทั้งจอ หัวอยู่กับที่แม้เลื่อนอ่าน
    await tab(page, 'รายวิชา').click();
    await button(page, /CE360/).click();
    const back = button(page, 'ย้อนกลับ');
    const title = page.getByRole('heading', { name: 'วิศวกรรมซอฟต์แวร์', exact: true });
    await expect.poll(async () => (await title.boundingBox())!.x).toBeLessThan(70);
    await expect(bar).not.toBeInViewport();
    await expect(text(page, 'ประวัติเข้าเรียน')).toBeAttached();
    // รอหน้าเลื่อนเข้ามาจนนิ่งก่อนค่อยจำตำแหน่ง
    await page.waitForTimeout(500);
    const at = await title.boundingBox();
    await scroll(400);
    await page.waitForTimeout(500);
    expect(await title.boundingBox()).toEqual(at);
    await expect(back).toBeInViewport({ ratio: 1 });
    // ปัดกลับแล้วเมนูกลับมา
    await page.mouse.move(6, 300);
    await page.mouse.down();
    await page.mouse.move(370, 305, { steps: 8 });
    await page.mouse.up();
    await expect(back).toHaveCount(0);
    await shown();
  });

  test('เครื่องที่มีแถบเวลา หัวหน้าอยู่ใต้แถบ เลื่อนแล้วเนื้อหาลอดขึ้นไปและแถบเบลอยังอยู่', async ({ page }) => {
    const BAR = 59;
    await page.setViewportSize({ width: 393, height: 600 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: BAR, bottom: 34, left: 0, right: 0 } });
    await start(page);
    const y = async (name: string) => (await page.getByRole('heading', { name, exact: true }).boundingBox())!.y;
    const scroll = async (by: number) => { await page.mouse.move(200, 300); await page.mouse.wheel(0, by); };
    const blur = page.getByTestId('top-blur').last();
    for (const [name, title] of [['บัญชี', 'บัญชีของฉัน'], ['รายวิชา', 'รายวิชาของฉัน'], ['ตารางเรียน', 'ตารางเรียน']]) {
      await tab(page, name).click();
      await expect.poll(() => y(title)).toBeGreaterThanOrEqual(BAR);
      await scroll(40);
      await expect.poll(() => y(title)).toBeLessThan(BAR);
      expect((await blur.boundingBox())!.y).toBe(0);
      await scroll(-200);
      await expect.poll(() => y(title)).toBeGreaterThanOrEqual(BAR);
    }
    await button(page, /คาบถัดไป/).click();
    const back = button(page, 'ย้อนกลับ');
    const row = (await back.boundingBox())!;
    expect(row.y).toBeGreaterThanOrEqual(BAR);
    expect(await y('วิศวกรรมซอฟต์แวร์')).toBeGreaterThanOrEqual(BAR);
  });

  test('เปิดหน้าซ้อน ทั้งหน้าเลื่อนมาจากขวาทับเมนูล่าง ไม่จางเข้า', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await start(page);
    await tab(page, 'รายวิชา').click();
    await expect(button(page, /CE360/)).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const frames: { x: number; opacity: number; bar: number }[] = [];
      (window as unknown as { frames: typeof frames }).frames = frames;
      const look = () => {
        const back = document.querySelector<HTMLElement>('[aria-label=ย้อนกลับ]');
        if (back) {
          let opacity = 1;
          for (let at: HTMLElement | null = back; at; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
          // ขอบขวาของส่วนที่ยังเห็นเมนูล่าง ต้องไม่เลยขอบซ้ายของหน้าที่เข้ามา
          let clip: HTMLElement | null = [...document.querySelectorAll<HTMLElement>('[role=tablist]')].pop()!;
          while (clip && getComputedStyle(clip).overflow !== 'hidden') clip = clip.parentElement;
          frames.push({ x: back.getBoundingClientRect().x, opacity, bar: clip!.getBoundingClientRect().right });
        }
        if (frames.length < 60) requestAnimationFrame(look);
      };
      look();
    });
    await button(page, /CE360/).click();
    await page.waitForFunction(() => (window as unknown as { frames: unknown[] }).frames.length >= 60);
    const frames = await page.evaluate(() => (window as unknown as { frames: { x: number; opacity: number; bar: number }[] }).frames);
    const end = frames[frames.length - 1];
    expect(frames[0].x).toBeGreaterThan(300);
    expect(end.x).toBeLessThan(20);
    expect(Math.min(...frames.map(({ opacity }) => opacity))).toBe(1);
    expect(frames.every(({ x }, index) => !index || x <= frames[index - 1].x + 1), `${frames.map(({ x }) => Math.round(x))}`).toBe(true);
    // ลูกศรอยู่ห่างขอบหน้าเท่าเดิมตลอด
    expect(frames.filter(({ x, bar }) => Math.abs(bar - (x - end.x)) >= 2)).toEqual([]);
  });

  test('กดย้อนกลับ หน้าเลื่อนออกแบบเดียวกับปัด หน้าเดิมเห็นอยู่ตลอดและไม่กระพริบ', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await start(page);
    await tab(page, 'รายวิชา').click();
    for (const how of ['กด', 'ปัด']) {
      await button(page, /CE360/).click();
      const back = button(page, 'ย้อนกลับ');
      await expect(back).toBeVisible();
      await page.waitForTimeout(500);
      // เก็บทุกเฟรม ความทึบรวมของหน้าเดิมกับตำแหน่งของทั้งสองหน้า
      await page.evaluate(() => {
        const heading = [...document.querySelectorAll<HTMLElement>('[role=heading]')].find(item => item.textContent === 'รายวิชาของฉัน')!;
        const frames: { opacity: number; x: number; back: number | null }[] = [];
        (window as unknown as { frames: typeof frames }).frames = frames;
        const look = () => {
          let opacity = 1;
          for (let at: HTMLElement | null = heading; at; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
          const button = [...document.querySelectorAll<HTMLElement>('[role=button],button')].find(item => item.getAttribute('aria-label') === 'ย้อนกลับ');
          frames.push({ opacity, x: heading.getBoundingClientRect().x, back: button ? button.getBoundingClientRect().x : null });
          if (frames.length < 400) requestAnimationFrame(look);
        };
        look();
      });
      if (how === 'กด') await back.click();
      else await swipe(page, [6, 500], [300, 505]);
      await expect(back).toHaveCount(0);
      await page.waitForTimeout(400);
      const frames = await page.evaluate(() => (window as unknown as { frames: { opacity: number; x: number; back: number | null }[] }).frames);
      const moving = frames.findIndex(({ back: x }) => x === null || x > 40);
      const seen = frames.slice(moving);
      expect(Math.min(...seen.map(({ opacity }) => opacity)), how).toBeGreaterThan(0.99);
      // ทั้งสองหน้าเลื่อนไปทางขวาอย่างเดียว ไม่เด้งกลับ
      for (const key of ['x', 'back'] as const) {
        const path = seen.map(frame => frame[key]).filter(value => value !== null);
        expect(path.every((value, index) => !index || value >= path[index - 1] - 1), `${how} ${key} ${path.map(Math.round)}`).toBe(true);
      }
    }
  });

  test('หน้าสั้นที่เลื่อนไม่ได้ เมนูล่างไม่ซ่อน', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 700 });
    await start(page);
    await tab(page, 'การลา').click();
    await expect(text(page, 'ยังไม่มีคำขอลา')).toBeVisible();
    await page.mouse.move(200, 300);
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(400);
    await expect(page.getByRole('tablist').last()).toBeInViewport({ ratio: 1 });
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

  test('รายการให้เลือกและปฏิทินลอยทับหน้า ส่วนอื่นไม่ขยับ แตะข้างนอกแล้วปิด', async ({ page }) => {
    await start(page, { api: replies({ 'POST /leave-requests/preview': read }) });
    await fill(page);
    const send = button(page, 'ส่งคำขอลา');
    const fits = async (inner: ReturnType<typeof text>) => {
      await page.waitForTimeout(350);
      const box = (await inner.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    };
    const course = page.getByRole('combobox', { name: 'รายวิชา' });
    const options = page.getByRole('radiogroup', { name: 'รายวิชา' });
    await course.scrollIntoViewIfNeeded();
    const before = (await send.boundingBox())!.y;
    await course.click();
    await expect(options).toBeVisible();
    await fits(options);
    expect((await send.boundingBox())!.y).toBe(before);
    await page.mouse.click(5, 5);
    await expect(options).toHaveCount(0);
    await course.click();
    await expect(options).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(options).toHaveCount(0);

    const end = button(page, /^[^,]+, 26 ธ\.ค\. 2569$/);
    await end.scrollIntoViewIfNeeded();
    const held = (await send.boundingBox())!.y;
    await end.click();
    const clear = button(page, 'ล้างวันที่');
    await expect(clear).toBeVisible();
    await fits(clear);
    expect((await send.boundingBox())!.y).toBe(held);
    await button(page, /28 ธันวาคม/).click();
    await expect(clear).toHaveCount(0);
    await expect(button(page, /28 ธ\.ค\. 2569/)).toBeVisible();
  });

  test('บอกตามที่อ่านได้จริง ไม่บอกว่ากรอกให้ทั้งที่ยังว่าง', async ({ page }) => {
    const api = await start(page, { api: replies({ 'POST /leave-requests/preview': read }) });
    const filled = text(page, 'กรอกให้แล้ว ตรวจก่อนส่ง');
    await fill(page);
    await expect(filled).toBeVisible();
    for (const [answer, message] of [
      [{ ...read, reason: '' }, 'ไม่พบเหตุผลในหลักฐาน กรอกเองได้'],
      [{ ...read, text: '', reason: '' }, 'อ่านไม่ออก ถ่ายใหม่หรือกรอกเอง'],
    ] as const) {
      api['POST /leave-requests/preview'] = answer;
      await button(page, 'เปลี่ยน').click();
      await attach(page);
      await expect(text(page, message)).toBeVisible();
      await expect(filled).toHaveCount(0);
      await expect(page.getByRole('textbox', { name: 'เหตุผลการลา' })).toHaveValue('');
    }
  });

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
        await expect(text(page, 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่')).toBeVisible();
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
    await button(page, 'ย้อนกลับ').click();
    await tab(page, 'รายวิชา').click();
    const loaded = page.waitForResponse(response => response.url().endsWith('/leave-requests/mine'));
    await tab(page, 'การลา').click();
    await loaded;
    drop();
    await page.waitForTimeout(500);
    await expect(page.getByText('ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่')).toHaveCount(0);
  });

  test('ชื่อในหลักฐานไม่ตรงกับบัญชี ส่งไม่ได้', async ({ page }) => {
    await start(page, { api: replies({ 'POST /leave-requests/preview': { ...read, nameCheck: 'mismatch' } }) });
    await fill(page);
    await expect(text(page, /ส่งไม่ได้ ชื่อในหลักฐานไม่ตรงกับบัญชี/)).toBeVisible();
    await expect(button(page, 'ส่งคำขอลา')).toBeDisabled();
  });

  test('อ่านหลักฐานไม่ได้ กรอกเหตุผลเองแล้วส่งได้', async ({ page }) => {
    await start(page, { api: replies({ 'POST /leave-requests/preview': fail(503, 'OCR_UNAVAILABLE', 'อ่านหลักฐานไม่ได้ตอนนี้'), 'POST /leave-requests': { id: 'l1', status: 'pending', ocrStatus: 'pending' } }) });
    await fill(page);
    await expect(text(page, /กรอกเหตุผลเองได้/)).toBeVisible();
    await page.getByRole('textbox', { name: 'เหตุผลการลา' }).fill('ท้องเสีย');
    await button(page, 'ส่งคำขอลา').click();
    await expect(text(page, 'ส่งคำขอลาแล้ว')).toBeVisible();
  });

  test('คาบไม่ตรงกับวันลาในหลักฐาน เตือนก่อนส่ง แก้วันแล้วคำเตือนหาย', async ({ page }) => {
    const oneDay = { ...read, documentDetails: { ...read.documentDetails, leaveEndDate: '' } };
    await start(page, { api: replies({ 'POST /leave-requests/preview': oneDay }) });
    await fill(page);
    const warning = text(page, 'คาบ ส. 26 ธ.ค. ไม่ตรงกับวันลาในหลักฐาน');
    await expect(warning).toBeVisible();
    await expect(button(page, 'ส่งคำขอลา')).toBeEnabled();
    await button(page, /^วันสิ้นสุดลา/).click();
    await button(page, /26 ธันวาคม/).click();
    await expect(warning).toHaveCount(0);
  });

  test('เช็กชื่อคาบนั้นไปแล้ว ส่งไม่ได้ บอกเหตุผลและเอาคาบออกให้', async ({ page }) => {
    const reason = 'ลาคาบที่เช็กชื่อแล้วไม่ได้ ถ้าผลผิดให้แจ้งอาจารย์';
    const api = await start(page, { api: replies({ 'POST /leave-requests/preview': read, 'POST /leave-requests': fail(409, 'ALREADY_CHECKED_IN', reason) }) });
    await fill(page);
    await expect(text(page, 'กรอกให้แล้ว ตรวจก่อนส่ง')).toBeVisible();
    api['GET /leave-requests/sessions'] = [];
    await button(page, 'ส่งคำขอลา').click();
    await expect(text(page, reason)).toBeVisible();
    await expect(button(page, /^นำคาบออก/)).toHaveCount(0);
  });

  test('ออกไปหน้าอื่นแล้วกลับมา ฟอร์มเริ่มใหม่', async ({ page }) => {
    await start(page, { api: replies({ 'POST /leave-requests/preview': read }) });
    await fill(page);
    await expect(page.getByRole('textbox', { name: 'เหตุผลการลา' })).toHaveValue('มีไข้สูง');
    await button(page, 'ย้อนกลับ').click();
    await tab(page, 'บัญชี').click();
    await tab(page, 'การลา').click();
    await button(page, 'ยื่นคำขอลา').click();
    await expect(page.getByRole('textbox', { name: 'เหตุผลการลา' })).toHaveValue('');
    await expect(button(page, 'ถ่ายรูป')).toBeVisible();
  });

  test('ออกตอนยังอ่านหลักฐานอยู่ ผลที่มาช้าไม่ลงฟอร์มใหม่', async ({ page }) => {
    const api = await start(page);
    let answer = () => {};
    const asked = new Promise<void>(resolve => {
      api['POST /leave-requests/preview'] = (route: Parameters<typeof json>[0]) => { answer = () => void json(route, read); resolve(); };
    });
    await fill(page);
    await asked;
    await button(page, 'ย้อนกลับ').click();
    await button(page, 'ยื่นคำขอลา').click();
    const reason = page.getByRole('textbox', { name: 'เหตุผลการลา' });
    await expect(reason).toHaveValue('');
    answer();
    await page.waitForTimeout(500);
    await expect(reason).toHaveValue('');
    await expect(button(page, 'ถ่ายรูป')).toBeEnabled();
  });

  test('ออกตอนกำลังส่งแล้วส่งไม่ผ่าน ที่กรอกไว้ยังอยู่', async ({ page }) => {
    const api = await start(page, { api: replies({ 'POST /leave-requests/preview': read }) });
    let drop = () => {};
    const asked = new Promise<void>(resolve => {
      api['POST /leave-requests'] = (route: Parameters<typeof json>[0]) => { drop = () => void route.abort(); resolve(); };
    });
    await fill(page);
    await expect(page.getByRole('textbox', { name: 'เหตุผลการลา' })).toHaveValue('มีไข้สูง');
    await button(page, 'ส่งคำขอลา').click();
    await asked;
    await button(page, 'ย้อนกลับ').click();
    drop();
    await button(page, 'กรอกคำขอลาต่อ').click();
    await expect(page.getByRole('textbox', { name: 'เหตุผลการลา' })).toHaveValue('มีไข้สูง');
    await expect(text(page, 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่')).toBeVisible();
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
    await expect(text(page, 'ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่')).toBeVisible();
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
    api['GET /leave-requests/mine'] = fail(401, 'UNAUTHORIZED', 'เข้าสู่ระบบใหม่');
    // ข้อมูลที่เตรียมไว้ตอนเข้าแอปเก่าแล้ว เปิดหน้าต้องถามใหม่
    await page.clock.fastForward('00:31');
    await tab(page, 'การลา').click();
    await expect(text(page, 'เข้าสู่ระบบใหม่')).toBeVisible();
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
    await expect(text(page, /บนเว็บ ClassPing/)).toBeVisible();
    await expect(tab(page, 'ตารางเรียน')).toHaveCount(0);
    // แจ้งเตือนมีเฉพาะนักศึกษา
    await expect(button(page, 'การแจ้งเตือน')).toHaveCount(0);
    await button(page, 'ออกจากระบบ').click();
    await expect(button(page, 'เข้าสู่ระบบด้วย Google')).toBeVisible();
  });
});

for (const [lang, names] of [
  ['en', { courses: 'Courses', leave: 'Leave', account: 'Account', ask: 'Request leave', course: 'Course', section: 'Section 001', manage: 'Manage schedule', notices: 'Notifications', back: 'Back' }],
  ['zh', { courses: '课程', leave: '请假', account: '账号', ask: '提交请假申请', course: '课程', section: '001 班', manage: '管理课表', notices: '通知', back: '返回' }],
] as const) {
  test(`ใช้ภาษา ${lang} แล้วไม่มีคำไทยของระบบค้างอยู่`, async ({ page }) => {
    await start(page, { lang, api: replies({ 'GET /leave-requests/mine': [leaveRequest('l1', 'pending', sessions[0])] }) });
    // ชื่อคน ชื่อวิชา ชื่อสอบ และปุ่มเลือกภาษาไทยเป็นไทยได้
    const data = ['นักศึกษา ตัวอย่าง', 'อ. ทดสอบ', 'ภาษาอังกฤษ', 'กลางภาค', 'มีไข้สูง', 'ไทย', ...courses.map(course => course.name)];
    const leftover = async () => {
      const shown = await page.locator('body').innerText();
      return data.reduce((rest, name) => rest.replaceAll(name, ''), shown).split('\n').filter(line => /[\u0e01-\u0e7f]{2}/.test(line));
    };
    const clean = () => expect.poll(leftover).toEqual([]);
    await expect(tab(page, names.courses)).toBeVisible();
    await clean();
    await tab(page, names.courses).click();
    await button(page, /CE360/).click();
    await expect(text(page, new RegExp(names.section))).toBeVisible();
    await clean();
    await button(page, names.back).click();
    await tab(page, names.leave).click();
    await clean();
    await button(page, names.ask).click();
    await page.getByRole('combobox', { name: names.course }).click();
    const course = page.getByText(`CE360 ${names.section}, ${courses[0].name}`);
    await expect(course).toBeVisible();
    await clean();
    await course.click();
    await clean();
    await button(page, names.back).click();
    await tab(page, names.account).click();
    await clean();
    await button(page, names.notices).click();
    await expect(page.getByRole('switch').filter({ visible: true })).toHaveCount(5);
    await clean();
    await button(page, names.back).click();
    await button(page, names.manage).click();
    await expect(text(page, /GE101/)).toBeVisible();
    await clean();
  });
}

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
  await button(page, 'ย้อนกลับ').click();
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
  const draft = { identity: timetable.identity, ownershipProof: 'proof', rows: timetable.rows, results: [{ index: 0, status: 'unmatched', message: 'ยังไม่พบวิชาที่รหัสและกลุ่มตรงกัน' }], warnings: [] };
  const enrolled = { index: 0, status: 'enrolled', message: 'เข้าร่วมรายวิชาแล้ว', courseId: 'g1' };

  test('อ่านแล้วบันทึกให้ คาบขึ้นในตารางเรียนทันที', async ({ page }) => {
    const api = await start(page, { api: replies(empty) });
    api['POST /me/timetable/preview'] = (route: Parameters<typeof json>[0]) => { api['GET /me/timetable'] = timetable; return json(route, { ...draft, savedTimetable: timetable, saveError: null }); };
    await upload(page);
    await expect(text(page, 'ภาษาอังกฤษ')).toBeVisible();
    await expect(text(page, /บันทึกแล้ว เก็บถึง 1 พ\.ค\. 2570/)).toBeVisible();
    await button(page, 'ย้อนกลับ').click();
    await expect(button(page, /คาบถัดไป.*วันศุกร์ที่ 25 ธันวาคม.*GE101/)).toBeVisible();
  });

  test('อัปโหลดแล้วเข้าวิชาที่ตรงกันให้เลย ไม่ต้องกดเข้าร่วม', async ({ page }) => {
    const api = await start(page, { api: replies(empty) });
    let asked = 0;
    api['POST /me/timetable/enroll'] = (route: Parameters<typeof json>[0]) => { asked++; return json(route, { results: [enrolled] }); };
    api['POST /me/timetable/preview'] = (route: Parameters<typeof json>[0]) => {
      api['GET /me/timetable'] = timetable; api['GET /me/studies'] = joinedStudies;
      return json(route, { ...draft, results: [enrolled], savedTimetable: timetable, saveError: null });
    };
    await upload(page);
    await expect(text(page, 'เข้าร่วมครบทุกวิชาแล้ว')).toBeVisible();
    await expect(button(page, /ค้นหารายวิชา/)).toHaveCount(0);
    expect(asked).toBe(0);
    // ออกแล้วกลับเข้ามา ไม่ชวนให้เข้าร่วมซ้ำ
    await button(page, 'ย้อนกลับ').click();
    await tab(page, 'บัญชี').click();
    await button(page, 'จัดการตารางเรียน').click();
    await expect(text(page, 'เข้าร่วมครบทุกวิชาแล้ว')).toBeVisible();
  });

  test('วิชายังไม่มีในระบบ บอกว่าจะเข้าให้เอง และค้นหาอีกครั้งได้', async ({ page }) => {
    const api = await start(page, { api: replies(empty) });
    api['POST /me/timetable/preview'] = (route: Parameters<typeof json>[0]) => { api['GET /me/timetable'] = timetable; return json(route, { ...draft, savedTimetable: timetable, saveError: null }); };
    await upload(page);
    await expect(text(page, 'ยังไม่พบวิชาที่รหัสและกลุ่มตรงกัน')).toBeVisible();
    await expect(text(page, 'อาจารย์เพิ่มวิชาเมื่อไร ระบบจะพาเข้าวิชาให้เอง')).toBeVisible();
    api['POST /me/timetable/enroll'] = (route: Parameters<typeof json>[0]) => { api['GET /me/studies'] = joinedStudies; return json(route, { results: [enrolled] }); };
    await button(page, 'ค้นหารายวิชาอีกครั้ง').click();
    await expect(text(page, 'เข้าร่วมครบทุกวิชาแล้ว')).toBeVisible();
    await expect(page.getByText('อาจารย์เพิ่มวิชาเมื่อไร ระบบจะพาเข้าวิชาให้เอง')).toHaveCount(0);
    // ค้นหาเสร็จแล้วปุ่มอื่นกดต่อได้
    for (const name of ['แก้ไข', 'อัปโหลดใหม่', 'ลบตารางเรียน']) await expect(button(page, name)).toBeEnabled();
  });

  test('อาจารย์เอาชื่อออกแล้ว บอกให้ติดต่ออาจารย์ ไม่บอกว่าเข้าร่วมแล้ว', async ({ page }) => {
    const message = 'อาจารย์เอาชื่อออกจากวิชานี้แล้ว';
    await start(page, { api: replies({ 'POST /me/timetable/enroll': { results: [{ index: 0, status: 'removed', message }] } }) });
    await tab(page, 'บัญชี').click();
    await button(page, 'จัดการตารางเรียน').click();
    await button(page, 'ค้นหารายวิชาเพื่อเข้าร่วม').click();
    await expect(text(page, message)).toBeVisible();
    await expect(page.getByText('เข้าร่วมครบทุกวิชาแล้ว')).toHaveCount(0);
  });

  test('แก้ตารางแล้วบันทึก เข้าวิชาที่ตรงกันให้เลย', async ({ page }) => {
    const api = await start(page);
    api['PUT /me/timetable'] = (route: Parameters<typeof json>[0]) => { api['GET /me/studies'] = joinedStudies; return json(route, { ...timetable, results: [enrolled] }); };
    await tab(page, 'บัญชี').click();
    await button(page, 'จัดการตารางเรียน').click();
    await button(page, 'แก้ไข').click();
    await button(page, 'บันทึก').click();
    await expect(text(page, 'เข้าร่วมครบทุกวิชาแล้ว')).toBeVisible();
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
    await expect(text(page, /วิชา GE101 ข้อมูลไม่ครบ/)).toBeVisible();
    expect(saved).toBe(0);
    await button(page, 'ยกเลิก').click();
    await expect(text(page, /13:00–15:00/)).toBeVisible();
  });

  test('ออกตอนแก้ค้างไว้ กลับเข้ามาเป็นของที่บันทึก', async ({ page }) => {
    await start(page);
    await tab(page, 'บัญชี').click();
    await button(page, 'จัดการตารางเรียน').click();
    await button(page, 'แก้ไข').click();
    await button(page, 'แก้ไขวิชา GE101').click();
    await page.getByRole('textbox', { name: /เวลาเริ่มเรียน/ }).fill('14:00');
    await button(page, 'ย้อนกลับ').click();
    await expect(page.getByRole('textbox', { name: /เวลาเริ่มเรียน/, includeHidden: true })).toHaveCount(0);
    await button(page, 'จัดการตารางเรียน').click();
    await expect(button(page, 'แก้ไข')).toBeVisible();
    await expect(text(page, /13:00–15:00/)).toBeVisible();
  });

  test('ออกตอนยังอ่านไฟล์อยู่ กลับเข้ามาเห็นผล', async ({ page }) => {
    const api = await start(page, { api: replies(empty) });
    let answer = () => {};
    const asked = new Promise<void>(resolve => {
      api['POST /me/timetable/preview'] = (route: Parameters<typeof json>[0]) => { answer = () => void fail(403, 'TIMETABLE_NOT_YOURS', 'เลขนักศึกษาในตารางไม่ตรงกับบัญชีนี้')(route); resolve(); };
    });
    await upload(page);
    await asked;
    await button(page, 'ย้อนกลับ').click();
    answer();
    await tab(page, 'บัญชี').click();
    await button(page, 'จัดการตารางเรียน').click();
    await expect(text(page, 'เลขนักศึกษาในตารางไม่ตรงกับบัญชีนี้')).toBeVisible();
  });
});

test.describe('กางและพับในหน้า', () => {
  // ตำแหน่งของชิ้นที่อยู่ข้างล่างทุกเฟรมหลังกด เดินเวลาเองทีละเฟรม เครื่องช้าหรือเร็วได้ผลเท่ากัน
  async function follow(page: Page, below: Locator, act: () => Promise<unknown>) {
    const element = (await below.elementHandle())!;
    const top = () => element.evaluate((item) => item.getBoundingClientRect().top);
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 1000);
    const seen = [await top()];
    await act();
    for (let frame = 0; frame < 56; frame += 1) { await page.clock.runFor(16); seen.push(await top()); }
    await page.clock.resume();
    return seen;
  }
  const between = (seen: number[]) => new Set(seen.map(Math.round).filter((y) => Math.abs(y - seen[0]) > 2 && Math.abs(y - seen.at(-1)!) > 2)).size;
  const openHistory = async (page: Page) => {
    await start(page);
    await tab(page, 'รายวิชา').click();
    await button(page, /CE360/).click();
    await expect(button(page, /มาเรียน/)).toBeVisible();
    await page.waitForTimeout(900);
    return { row: button(page, /ขาด$/), below: button(page, /มาสาย$/) };
  };

  test('ประวัติเข้าเรียน ตอนปิดค่อยๆ พับเหมือนตอนเปิด กดซ้ำเร็วก็ไม่ค้าง', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const { row, below } = await openHistory(page);
    const room = page.getByText('ห้องเรียน', { exact: true });
    const opening = await follow(page, below, () => row.click());
    await expect(room).toBeVisible();
    expect(opening.at(-1)! - opening[0]).toBeGreaterThan(40);
    expect(between(opening)).toBeGreaterThan(2);

    const closing = await follow(page, below, () => row.click());
    expect(Math.abs(closing.at(-1)! - opening[0])).toBeLessThan(1);
    expect(between(closing), `${closing.map(Math.round)}`).toBeGreaterThan(2);
    expect(closing.every((y, index) => !index || y <= closing[index - 1] + 0.5)).toBe(true);
    await expect(room).toHaveCount(0);

    await row.click();
    await row.click();
    await row.click();
    await page.waitForTimeout(600);
    await expect(room).toBeVisible();
    expect(Math.abs((await below.boundingBox())!.y - opening.at(-1)!)).toBeLessThan(1);
  });

  test('ตั้งเครื่องให้ลดการเคลื่อนไหว ปิดแล้วหายทันที', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { row, below } = await openHistory(page);
    await row.click();
    await expect(page.getByText('ห้องเรียน', { exact: true })).toBeVisible();
    expect(between(await follow(page, below, () => row.click()))).toBeLessThan(2);
    await expect(page.getByText('ห้องเรียน', { exact: true })).toHaveCount(0);
  });

  test('ใบลาและคาบที่เลือกไว้ ตอนปิดหรือเอาออกค่อยๆ พับ', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await start(page, { api: replies({ 'GET /leave-requests/mine': [leaveRequest('l1', 'approved'), leaveRequest('l2', 'pending', sessions[1])] }) });
    await tab(page, 'การลา').click();
    const cards = page.getByRole('button', { name: /CE(360|401),/ }).filter({ visible: true });
    await expect(cards).toHaveCount(2);
    await page.waitForTimeout(900);
    await cards.first().click();
    await page.waitForTimeout(500);
    expect(between(await follow(page, cards.last(), () => cards.first().click()))).toBeGreaterThan(2);

    await button(page, 'ยื่นคำขอลา').click();
    await page.getByRole('combobox', { name: 'รายวิชา' }).click();
    await page.getByRole('radio', { name: /CE360/ }).click();
    await page.getByRole('combobox', { name: 'วันและคาบเรียน' }).click();
    await page.getByRole('radio').first().click();
    const remove = button(page, /นำคาบออก/);
    await expect(remove).toHaveCount(1);
    await page.waitForTimeout(900);
    const seen = await follow(page, page.getByRole('combobox', { name: 'รายวิชา' }), () => remove.click());
    expect(between(seen), `${seen.map(Math.round)}`).toBeGreaterThan(2);
    await expect(remove).toHaveCount(0);
    // เอาออกแล้วเลือกใหม่ได้
    await page.getByRole('combobox', { name: 'วันและคาบเรียน' }).click();
    await page.getByRole('radio').first().click();
    await expect(remove).toHaveCount(1);
    await page.waitForTimeout(600);
    expect((await remove.boundingBox())!.height).toBeGreaterThan(40);
  });
});
