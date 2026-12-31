import { expect, test, type Page, type Route } from '@playwright/test';
import { allowFiles, attach, button, courses, fail, history, json, leaveRequest, offline, pass, replies, sessions, start, tab, text, timetable } from './app';

const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
const field = (page: Page, name: string | RegExp) => page.getByRole('textbox', { name }).filter({ visible: true }).first();

test('ตารางที่อ่านได้ไม่ครบ บอกว่าขาดอะไร กรอกครบทุกช่องแล้วจึงบันทึกได้', async ({ page }) => {
  const blank = { courseCode: '', courseName: '', section: '', teacherName: '', weekday: null, startTime: '', endTime: '', roomName: '' };
  const problem = 'บันทึกไม่ได้ เพราะข้อมูลยังไม่ครบ';
  const sent: { rows: unknown[]; ownershipProof: string }[] = [];
  const api = await start(page, { api: replies({
    'GET /me/timetable': null,
    'POST /me/timetable/preview': { identity: timetable.identity, ownershipProof: 'proof', rows: [blank], results: [], warnings: [], savedTimetable: null, saveError: problem },
    'PUT /me/timetable': (route: Route) => { const body = route.request().postDataJSON(); sent.push(body); return json(route, { ...timetable, rows: body.rows, results: [] }); },
  }) });
  await allowFiles(page);
  await tab(page, 'บัญชี').click();
  await button(page, 'จัดการตารางเรียน').click();
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'อัปโหลดตารางเรียน').click();
  await (await chooser).setFiles(pdf('ตาราง.pdf'));
  await expect(text(page, problem)).toBeVisible();
  for (const missing of ['ไม่พบชื่อวิชา', 'ไม่พบรหัสวิชา', 'ยังไม่ระบุกลุ่ม', 'ยังไม่ระบุวัน', 'ยังไม่ระบุเวลา', 'ยังไม่ระบุห้อง', 'ยังไม่ระบุอาจารย์ผู้สอน'])
    await expect(text(page, missing)).toBeVisible();
  // ยังไม่ได้บันทึก เริ่มใหม่หรือลบทิ้งได้
  await expect(button(page, 'อัปโหลดใหม่')).toBeEnabled();
  await expect(button(page, 'ลบตารางเรียน')).toBeEnabled();

  // กดบันทึกทั้งที่ยังขาด ช่องของวิชานั้นกางให้เลย กรอกทีละช่องก็ยังไม่ผ่านจนกว่าจะครบ
  const blocked = async (name: string) => {
    await button(page, 'บันทึก').click();
    await expect(text(page, `วิชา ${name} ข้อมูลไม่ครบ`)).toBeVisible();
  };
  await blocked('1');
  for (const [name, value] of [['รหัสวิชา', 'GE202'], ['กลุ่มเรียน', '003'], ['ชื่อวิชา', 'สถิติ'], ['ห้องเรียน / ออนไลน์', '305'], ['อาจารย์ผู้สอน', 'อ. ทดสอบ'], ['เวลาเริ่มเรียน', '09:00'], ['เวลาสิ้นสุดเรียน', '12:00']]) {
    await field(page, new RegExp(`^${name} วิชาที่ 1`)).fill(value);
    await blocked('GE202');
  }
  await page.getByRole('combobox', { name: 'วันเรียน' }).click();
  await page.getByRole('radio', { name: 'อาทิตย์' }).click();
  await expect(text(page, 'วันอาทิตย์, 09:00–12:00, ห้อง 305')).toBeVisible();
  for (const [name, wrong, right] of [['เวลาสิ้นสุดเรียน', '09:00', '12:00'], ['เวลาสิ้นสุดเรียน', '24:00', '12:00'], ['เวลาเริ่มเรียน', '9:00', '09:00'], ['ชื่อวิชา', '  ', 'สถิติ']]) {
    await field(page, new RegExp(`^${name}`)).fill(wrong);
    await blocked('GE202');
    await field(page, new RegExp(`^${name}`)).fill(right);
    // แก้แล้วข้อความเดิมหายไปก่อน ไม่ต้องรอกดบันทึก
    await expect(page.getByText(/ข้อมูลไม่ครบ หรือเวลา/)).toHaveCount(0);
  }
  expect(sent).toEqual([]);
  api['GET /me/timetable'] = timetable;
  await button(page, 'บันทึก').click();
  await expect(text(page, /บันทึกแล้ว เก็บถึง/)).toBeVisible();
  await expect.poll(() => sent).toEqual([{ rows: [{ courseCode: 'GE202', courseName: 'สถิติ', section: '003', teacherName: 'อ. ทดสอบ', weekday: 0, startTime: '09:00', endTime: '12:00', roomName: '305' }], ownershipProof: 'proof' }]);
});

test('ค้นหาวิชาด้วยกลุ่มเรียน วิชาที่ไม่มีกลุ่มไม่ขึ้นมาด้วย', async ({ page }) => {
  const more = Array.from({ length: 8 }, (_, index) => ({ id: `x${index}`, code: `SC10${index}`, name: `วิชาที่ ${index}`, section: `70${index}` }));
  await start(page, { api: replies({ 'GET /me/studies': { from: '2026-12-20', to: '2026-12-30', courses: [...courses, ...more], sessions: [] } }) });
  await tab(page, 'รายวิชา').click();
  const search = page.getByRole('textbox', { name: 'ค้นหารายวิชา' });
  const all = page.getByRole('button', { name: /(CE|SC|GE)\d{3}/ }).filter({ visible: true });
  await search.fill('703');
  await expect(all).toHaveCount(1);
  await expect(all).toContainText('SC103');
  for (const word of ['undefined', 'null']) { await search.fill(word); await expect(all).toHaveCount(0); }
});

test('หน้าวิชาบอกว่าเป็นคาบถัดไปหรือกำลังเรียน ตรงตามเวลา', async ({ page }) => {
  const { student } = replies()['GET /me/reports/attendance/c1'] as { student: object };
  const today = { ...history[0], sessionId: 's1', onDate: sessions[0].onDate, startsAt: sessions[0].startsAt, endsAt: sessions[0].endsAt, status: 'unrecorded' };
  await start(page, { api: replies({ 'GET /me/reports/attendance/c1': { student: { ...student, sessions: [...history, today] } } }) });
  await tab(page, 'รายวิชา').click();
  await button(page, /CE360/).click();
  await expect(page.getByRole('heading', { name: 'ประวัติเข้าเรียน' })).toBeVisible();
  await expect(button(page, /12 ธ\.ค\./)).toBeVisible();
  await expect(page.getByRole('button', { name: /24 ธ\.ค\./ }).filter({ visible: true })).toHaveCount(0);
  // เริ่ม 09:00 ตอนนี้ 08:35
  await page.clock.runFor(24 * 60_000);
  await expect(text(page, 'คาบถัดไป')).toBeVisible();
  await page.clock.runFor(2 * 60_000);
  await expect(text(page, 'กำลังเรียน')).toBeVisible();
  await expect(page.getByText('คาบถัดไป').filter({ visible: true })).toHaveCount(0);
  // คาบที่เริ่มแล้วเข้ามาอยู่ในประวัติ เลิกแล้วไม่ค้างว่ากำลังเรียน
  await expect(button(page, /24 ธ\.ค\./)).toBeVisible();
  await page.clock.runFor(3 * 60 * 60_000);
  await expect(page.getByText('กำลังเรียน').filter({ visible: true })).toHaveCount(0);
});

test('วิชาที่อาจารย์จำกัดการขาดและลา บอกว่าใช้ไปกี่ครั้ง เหลือเท่าไหร่ และหมดสิทธิ์สอบหรือยัง', async ({ page }) => {
  const all = [...courses, { id: 'c3', code: 'CE500', name: 'สัมมนา', section: null }, { id: 'c4', code: 'CE600', name: 'ฝึกงาน', section: null }, { id: 'c5', code: 'CE700', name: 'ปฏิบัติการ', section: null }];
  const { summary, courses: [first] } = replies()['GET /me/reports/attendance'] as { summary: object; courses: { counts: object }[] };
  const { student } = replies()['GET /me/reports/attendance/c1'] as { student: object };
  // c2 ลา 2 แต่ครั้งหนึ่งเป็นคาบสอบ, c4 เหมือนคำตอบของเซิร์ฟเวอร์ที่ยังไม่มีข้อมูลนี้
  const results: Record<string, object> = {
    c1: { counts: { present: 6, late: 2, absent: 3, leave: 1, pending: 0, total: 12 }, missed: { count: 4, max: 3 } },
    c2: { counts: { present: 6, late: 2, absent: 2, leave: 2, pending: 0, total: 12 }, missed: { count: 3, max: 3 } },
    c3: { missed: { count: 2, max: 3 } }, c4: {},
    c5: { counts: { present: 12, late: 0, absent: 0, leave: 0, pending: 0, total: 12 }, missed: { count: 0, max: 0 } },
  };
  await start(page, { api: replies({
    'GET /me/studies': { from: '2026-12-20', to: '2026-12-30', courses: all, sessions: [] },
    'GET /me/reports/attendance': { summary, courses: all.map(course => ({ ...first, course, ...results[course.id] })) },
    ...Object.fromEntries(all.map(({ id }) => [`GET /me/reports/attendance/${id}`, { student: { ...student, ...results[id] } }])),
  }) });
  await tab(page, 'รายวิชา').click();
  await expect(button(page, /CE360/)).toContainText('หมดสิทธิ์สอบ');
  await expect(button(page, /CE401/)).toContainText('ขาดและลาครบแล้ว');
  // ยังเหลืออยู่บอกแค่จำนวนที่ขาดเหมือนวิชาที่ไม่จำกัด
  for (const code of [/CE500/, /CE600/]) await expect(button(page, code)).toContainText('91.7%ขาด 1');

  // ตั้งไว้ 0 แต่ยังไม่เคยขาด ไม่ขึ้นว่าครบตั้งแต่ต้นเทอม
  await expect(button(page, /CE700/)).not.toContainText('ครบแล้ว');

  const shown = page.getByText(/^ขาดและลา \d|สิทธิ์สอบ|ได้อีก|ไม่นับคาบสอบ/).filter({ visible: true });
  for (const [code, lines] of [[/CE360/, ['ขาดและลา 4/3 ครั้ง', 'หมดสิทธิ์สอบ']], [/CE401/, ['ขาดและลา 3/3 ครั้ง', 'ขาดหรือลาอีกครั้งจะหมดสิทธิ์สอบ', 'ไม่นับคาบสอบ']], [/CE500/, ['ขาดและลา 2/3 ครั้ง', 'ขาดหรือลาได้อีก 1 ครั้ง']], [/CE600/, []]] as const) {
    await button(page, code).click();
    await expect(page.getByRole('heading', { name: 'ประวัติเข้าเรียน' })).toBeVisible();
    await expect(shown).toHaveText([...lines]);
    await button(page, 'ย้อนกลับ').click();
    await expect(page.getByRole('heading', { name: 'รายวิชาทั้งหมด' })).toBeVisible();
  }
});

test('คาบสอบใช้คำเดียวกันทั้งหน้าแรกและหน้าวิชา ก่อนสอบและระหว่างสอบ', async ({ page }) => {
  const { student } = replies()['GET /me/reports/attendance/c2'] as { student: object };
  const exam = { ...history[0], sessionId: 's2', onDate: sessions[1].onDate, startsAt: sessions[1].startsAt, endsAt: sessions[1].endsAt, kind: 'exam', title: 'กลางภาค', status: 'unrecorded' };
  await start(page, { api: replies({ 'GET /me/studies': { from: '2026-12-20', to: '2026-12-30', courses, sessions: [sessions[1]] }, 'GET /me/timetable': null, 'GET /me/reports/attendance/c2': { student: { ...student, sessions: [exam] } } }) });
  await expect(button(page, /สอบถัดไป/)).toBeVisible();
  await tab(page, 'รายวิชา').click();
  await button(page, /CE401/).click();
  await expect(text(page, 'สอบถัดไป')).toBeVisible();
  await expect(text(page, 'ห้อง 593, กลางภาค')).toBeVisible();
  await page.clock.setSystemTime('2026-12-24T18:10:00+07:00');
  await pass(page, 60_000);
  await expect(text(page, 'กำลังสอบ')).toBeVisible();
  await expect(page.getByText(/กำลังเรียน|คาบถัดไป/).filter({ visible: true })).toHaveCount(0);
  await button(page, 'ย้อนกลับ').click();
  await tab(page, 'ตารางเรียน').click();
  await expect(button(page, /กำลังสอบ/)).toBeVisible();
});

test('เน็ตหลุดในหน้าวิชา เตือนที่เดียว ลองใหม่ครั้งเดียวโหลดให้ครบ', async ({ page }) => {
  const api = await start(page);
  await tab(page, 'รายวิชา').click();
  await button(page, /CE360/).click();
  // หัวข้อขึ้นตั้งแต่ตอนโหลด ต้องรอคาบจริง
  await expect(button(page, /12 ธ\.ค\./)).toBeVisible();
  const paths = ['GET /me/studies', 'GET /me/timetable', 'GET /me/reports/attendance', 'GET /me/reports/attendance/c1'];
  const loaded = paths.map(path => api[path]);
  for (const path of paths) api[path] = offline;
  await page.clock.runFor(31_000);
  await button(page, 'ย้อนกลับ').click();
  await button(page, /CE360/).click();
  const alerts = page.getByRole('alert').filter({ visible: true }), retry = page.getByRole('button', { name: 'ลองใหม่' }).filter({ visible: true });
  await expect(alerts).toHaveText(['ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่']);
  await expect(retry).toHaveCount(1);
  // ข้อมูลที่โหลดไว้แล้วยังดูได้
  await expect(page.getByRole('heading', { name: 'ประวัติเข้าเรียน' })).toBeVisible();

  // โหลดไม่ได้แค่ผลเข้าเรียน ต้องยังบอก
  paths.forEach((path, index) => { if (!path.endsWith('c1')) api[path] = loaded[index]; });
  await retry.click();
  await expect(alerts).toHaveText(['ต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่']);
  api[paths[3]] = loaded[3];
  await retry.click();
  await expect(alerts).toHaveCount(0);
});

test('อาจารย์แก้ผลระหว่างนั้น เห็นในหน้าวิชาแล้วหน้ารวมกับหน้าแรกต้องตรงกัน และถามเพิ่มเฉพาะตอนไม่ตรง', async ({ page }) => {
  let asked = 0;
  const old = replies()['GET /me/reports/attendance'] as { summary: object; courses: object[] };
  const now = { counts: { present: 5, late: 1, absent: 4, leave: 2, pending: 0, total: 12 }, attendanceRate: 66.7, missed: { count: 6, max: 3 } };
  let summary: object = old;
  const { student } = replies()['GET /me/reports/attendance/c1'] as { student: object };
  const api = await start(page, { api: replies({ 'GET /me/reports/attendance': (route: Route) => { asked += 1; return json(route, summary); } }) });
  await tab(page, 'รายวิชา').click();
  await button(page, /CE360/).click();
  await expect(page.getByRole('heading', { name: 'ประวัติเข้าเรียน' })).toBeVisible();
  await button(page, 'ย้อนกลับ').click();
  await expect(button(page, /CE360/)).toContainText('91.7%');
  const before = asked;

  api['GET /me/reports/attendance/c1'] = { student: { ...student, ...now } };
  summary = { summary: { ...now, missed: undefined }, courses: [{ ...old.courses[0], ...now }, old.courses[1]] };
  await page.clock.runFor(31_000);
  await button(page, /CE360/).click();
  await expect(text(page, 'หมดสิทธิ์สอบ')).toBeVisible();
  await button(page, 'ย้อนกลับ').click();
  await expect(button(page, /CE360/)).toContainText('66.7%หมดสิทธิ์สอบ');
  await expect(text(page, '66.7%')).toBeVisible();
  expect(asked).toBe(before + 1);
  await tab(page, 'ตารางเรียน').click();
  await expect(button(page, /อัตราการเข้าเรียนรวม/)).toContainText('66.7%');
});

test('การ์ดคาบถัดไป ชื่อสอบยาวแค่ไหนทุกบรรทัดก็ชิดขวาแนวเดียวกัน', async ({ page }) => {
  const { student } = replies()['GET /me/reports/attendance/c1'] as { student: { sessions: object[] } };
  const exam = { ...student.sessions[0], sessionId: 'x', onDate: '2026-12-26', startsAt: '2026-12-26T13:00:00+07:00', endsAt: '2026-12-26T15:00:00+07:00', kind: 'exam', title: 'สอบกลางภาคภาคปฏิบัติ', roomName: 'ห้องปฏิบัติการคอมพิวเตอร์', status: 'unrecorded' };
  await start(page, { api: replies({ 'GET /me/reports/attendance/c1': { student: { ...student, sessions: [exam, ...student.sessions] } } }) });
  await tab(page, 'รายวิชา').click();
  await button(page, /CE360/).click();
  const right = async (what: string | RegExp) => { const box = (await page.getByText(what).filter({ visible: true }).first().boundingBox())!; return Math.round(box.x + box.width); };
  await expect(text(page, /13:00–15:00/)).toBeVisible();
  const label = (await page.getByText('สอบถัดไป', { exact: true }).filter({ visible: true }).boundingBox())!;
  expect((await page.getByText(/13:00–15:00/).filter({ visible: true }).first().boundingBox())!.y).toBeLessThan(label.y + label.height);
  expect(await right(/13:00–15:00/)).toBe(await right(/สอบกลางภาคภาคปฏิบัติ/));
});

test('มีคาบเรียนก่อนถึงวันสอบ หน้าวิชาบอกทั้งคาบถัดไปและสอบถัดไป', async ({ page }) => {
  const { student } = replies()['GET /me/reports/attendance/c1'] as { student: { sessions: object[] } };
  const at = (day: string, more: object) => ({ ...student.sessions[0], sessionId: day, onDate: day, startsAt: `${day}T13:00:00+07:00`, endsAt: `${day}T15:00:00+07:00`, status: 'unrecorded', ...more });
  const sessions = [at('2027-01-08', { kind: 'exam', title: 'กลางภาค' }), at('2026-12-26', { kind: 'class', title: null }), ...student.sessions];
  await start(page, { api: replies({ 'GET /me/reports/attendance/c1': { student: { ...student, sessions } } }) });
  await tab(page, 'รายวิชา').click();
  await button(page, /CE360/).click();
  await expect(text(page, /26 ธ.ค., 13:00–15:00/)).toBeVisible();
  await expect(text(page, 'คาบถัดไป')).toBeVisible();
  await expect(text(page, 'สอบถัดไป')).toBeVisible();
  await expect(text(page, /8 ม.ค., 13:00–15:00/)).toBeVisible();
});

test('วิชาที่ยังไม่มีคาบไหนเริ่ม บอกว่ายังไม่มี ไม่ใช่ว่ากรองแล้วไม่เจอ', async ({ page }) => {
  await start(page);
  await tab(page, 'รายวิชา').click();
  await button(page, /CE401/).click();
  await expect(text(page, 'ยังไม่มีคาบที่เริ่มเรียนแล้ว')).toBeVisible();
  await expect(page.getByText('ไม่มีคาบตามที่เลือก')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ตัวกรอง' }).filter({ visible: true })).toHaveCount(0);
});

test('หน้าบัญชีบอกว่าลงทะเบียนใบหน้าครบหรือยัง และไม่มีแถวว่างของข้อมูลที่ไม่มี', async ({ page }) => {
  const { 'GET /me': me } = replies();
  await start(page, { api: replies({ 'GET /me': { ...me as object, pdpaConsentAt: null, identityVerifiedAt: null, faculty: 'วิทยาลัยนวัตกรรมด้านเทคโนโลยีและวิศวกรรมศาสตร์' }, 'GET /me/face': { done: [], complete: false, verified: false } }) });
  await button(page, 'ไม่ยินยอม').click();
  await button(page, 'เข้าใช้งานแอป').click();
  await tab(page, 'บัญชี').click();
  await expect(text(page, 'ยังไม่ครบ')).toBeVisible();
  await expect(text(page, 'คณะ')).toBeVisible();
  await expect(page.getByText('สาขา', { exact: true }).filter({ visible: true })).toHaveCount(0);
});

test.describe('ใบลา', () => {
  const read = { text: 'ใบรับรองแพทย์', reason: 'มีไข้สูง', documentDetails: { facility: 'คลินิกตัวอย่าง', documentDate: '2026-12-24', leaveStartDate: '2026-12-26', leaveEndDate: '2026-12-26' }, missingFields: [], nameCheck: 'match', warnings: [] };
  const reason = (page: Page) => page.getByRole('textbox', { name: 'เหตุผลการลา' });
  const open = async (page: Page) => {
    await allowFiles(page);
    await tab(page, 'การลา').click();
    await button(page, 'ยื่นคำขอลา').click();
  };
  const choose = async (page: Page) => {
    await page.getByRole('combobox', { name: 'รายวิชา' }).click();
    await page.getByRole('radio', { name: /CE360/ }).click();
    await page.getByRole('combobox', { name: 'วันและคาบเรียน' }).click();
    await page.getByRole('radio', { name: /26 ธ\.ค\./ }).click();
  };
  // ฟอร์มเปล่า ไม่มีอะไรของรอบก่อนค้าง
  const blank = async (page: Page) => {
    await expect(reason(page)).toHaveValue('');
    await expect(page.getByRole('combobox', { name: 'รายวิชา' })).toContainText('เลือกรายวิชาที่ต้องการลา');
    await expect(page.getByRole('combobox', { name: 'วันและคาบเรียน' })).toHaveCount(0);
    await expect(button(page, 'ถ่ายรูป')).toBeEnabled();
    for (const left of ['ใบรับรองแพทย์.pdf', 'ข้อมูลในหลักฐาน', /ตรวจก่อนส่ง/, /ไม่ตรงกับบัญชี/, /^(เลือกคาบที่ต้องการลา|เลือกหลักฐานการลา|ใส่เหตุผลการลา)$/, 'กำลังอ่านหลักฐาน…'])
      await expect(page.getByText(left).filter({ visible: true })).toHaveCount(0);
  };

  test('ใบที่ถ่ายไกลเตือนให้ถ่ายใหม่ แต่ยังกรอกข้อมูลให้และส่งได้ ถ่ายใหม่แล้วคำเตือนหาย', async ({ page }) => {
    const FAR = 'ถ่ายไกลไป โปรดถ่ายใหม่';
    const api = await start(page, { api: replies({ 'POST /leave-requests/preview': { ...read, warnings: [FAR] } }) });
    await open(page);
    await choose(page);
    await attach(page);
    await expect(text(page, FAR)).toBeVisible();
    await expect(reason(page)).toHaveValue('มีไข้สูง');
    await expect(button(page, 'ส่งคำขอลา')).toBeEnabled();
    api['POST /leave-requests/preview'] = read;
    await button(page, 'เปลี่ยน').click();
    await attach(page);
    await expect(page.getByText(FAR)).toHaveCount(0);
    await expect(button(page, 'ส่งคำขอลา')).toBeEnabled();
  });

  test('แนบผิดใบ ชื่อไม่ตรง เปลี่ยนไฟล์แล้วข้อมูลเป็นของใบใหม่ทั้งหมดและส่งได้', async ({ page }) => {
    let answer = () => {}, sent = '';
    const wrong = { ...read, reason: 'ปวดท้อง', documentDetails: { ...read.documentDetails, facility: 'โรงพยาบาลอื่น' }, nameCheck: 'mismatch', warnings: ['ชื่อในเอกสารเป็นของคนอื่น'] };
    const api = await start(page, { api: replies({
      'POST /leave-requests/preview': (route: Route) => { answer = () => void json(route, wrong); },
      'POST /leave-requests': (route: Route) => { sent = route.request().postData() ?? ''; return json(route, { id: 'l1', status: 'pending', ocrStatus: 'pending' }); },
    }) });
    await open(page);
    await choose(page);
    await attach(page);
    await expect(text(page, 'กำลังอ่านหลักฐาน…')).toBeVisible();
    await expect(button(page, 'ส่งคำขอลา')).toBeDisabled();
    await expect(page.getByText('ข้อมูลในหลักฐาน').filter({ visible: true })).toHaveCount(0);
    answer();
    await expect(text(page, 'ชื่อในเอกสารเป็นของคนอื่น')).toBeVisible();
    await expect(text(page, /ส่งไม่ได้ ชื่อในหลักฐานไม่ตรงกับบัญชี/)).toBeVisible();
    await expect(page.getByText('กำลังอ่านหลักฐาน…')).toHaveCount(0);

    api['POST /leave-requests/preview'] = read;
    await button(page, 'เปลี่ยน').click();
    await attach(page);
    await expect(reason(page)).toHaveValue('มีไข้สูง');
    await expect(page.getByText(/คนอื่น|ไม่ตรงกับบัญชี/)).toHaveCount(0);
    await expect(text(page, 'ข้อมูลในหลักฐาน')).toBeVisible();
    await field(page, /สถานพยาบาล/).fill('คลินิกใหม่');
    await button(page, 'ส่งคำขอลา').click();
    await expect(text(page, 'ส่งคำขอลาแล้ว')).toBeVisible();
    expect(sent).toContain('คลินิกใหม่');
    expect(sent).toContain('2026-12-26');
    expect(sent).not.toMatch(/โรงพยาบาลอื่น|ปวดท้อง/);
    await button(page, 'ยื่นคำขอลา').click();
    await blank(page);
    // ใบใหม่ไม่มีข้อมูลในหลักฐานของใบก่อน
    api['POST /leave-requests/preview'] = { ...read, reason: '', documentDetails: { facility: '', documentDate: '', leaveStartDate: '', leaveEndDate: '' } };
    await choose(page);
    await attach(page);
    await expect(field(page, /สถานพยาบาล/)).toHaveValue('');
  });

  test('ส่งอยู่กดซ้ำไม่ได้ ส่งไม่ผ่านบอกเหตุผลแล้วกดส่งใหม่ได้ ปิดฟอร์มหลังจากนั้นล้างให้', async ({ page }) => {
    let turns = 0, answer = () => {};
    await start(page, { api: replies({
      'POST /leave-requests/preview': read,
      'POST /leave-requests': (route: Route) => { turns++; answer = () => void fail(503, 'DB_UNAVAILABLE', 'ระบบไม่พร้อม ลองใหม่')(route); },
    }) });
    await open(page);
    await choose(page);
    await attach(page);
    await expect(reason(page)).toHaveValue('มีไข้สูง');
    await button(page, 'ส่งคำขอลา').click();
    // ระหว่างส่งปุ่มเป็นวงหมุน แก้อะไรไม่ได้
    await expect(page.getByText('ส่งคำขอลา', { exact: true }).filter({ visible: true })).toHaveCount(0);
    await expect(reason(page)).not.toBeEditable();
    await expect(button(page, /^นำคาบออก/)).toBeDisabled();
    answer();
    await expect(text(page, 'ระบบไม่พร้อม ลองใหม่')).toBeVisible();
    await expect(button(page, 'ส่งคำขอลา')).toBeEnabled();
    await expect(reason(page)).toBeEditable();
    // ส่งอีกครั้ง ข้อความเดิมหายไประหว่างรอ
    await button(page, 'ส่งคำขอลา').click();
    await expect(page.getByText('ระบบไม่พร้อม ลองใหม่')).toHaveCount(0);
    answer();
    await expect(text(page, 'ระบบไม่พร้อม ลองใหม่')).toBeVisible();
    await expect.poll(() => turns).toBe(2);
    await button(page, 'ย้อนกลับ').click();
    await expect(button(page, 'ยื่นคำขอลา')).toBeVisible();
    await expect(page.getByText('กรอกคำขอลาต่อ')).toHaveCount(0);
    await button(page, 'ยื่นคำขอลา').click();
    await blank(page);
  });

  test('เลือกคาบแล้วไม่ขึ้นให้เลือกซ้ำ ไม่มีคาบของวิชาอื่นปน ครบแล้วบอกว่าครบ', async ({ page }) => {
    await start(page);
    await open(page);
    await choose(page);
    const more = page.getByRole('combobox', { name: 'เพิ่มคาบอื่น' });
    await more.click();
    const options = page.getByRole('radio').filter({ visible: true });
    await expect(options).toHaveCount(1);
    await expect(options).toContainText('24 ธ.ค.');
    // เลือกวิชาไว้แล้ว ไม่ต้องบอกรหัสวิชาซ้ำในทุกคาบ
    await expect(options).not.toContainText('CE360');
    await options.click();
    await expect(more).toBeDisabled();
    await expect(more).toContainText('เลือกครบทุกคาบของวิชานี้แล้ว');
    await button(page, /^นำคาบออก.*24 ธ\.ค\./).click();
    await expect(more).toBeEnabled();
  });

  test('ระหว่างอ่านหลักฐาน กดอะไรที่ทำให้ข้อมูลสลับกันไม่ได้ และยังไม่เตือนเรื่องวันลา', async ({ page }) => {
    let answer = () => {};
    const outside = { ...read, documentDetails: { ...read.documentDetails, leaveStartDate: '2026-12-01', leaveEndDate: '2026-12-02' } };
    const api = await start(page, { api: replies({ 'POST /leave-requests/preview': outside }) });
    await open(page);
    await choose(page);
    await attach(page);
    await expect(text(page, /ไม่ตรงกับวันลาในหลักฐาน/)).toBeVisible();
    api['POST /leave-requests/preview'] = (route: Route) => { answer = () => void json(route, { ...read, nameCheck: 'mismatch' }); };
    await button(page, 'เปลี่ยน').click();
    await attach(page);
    await expect(text(page, 'กำลังอ่านหลักฐาน…')).toBeVisible();
    for (const name of [/^นำคาบออก/, 'เปลี่ยน', 'ส่งคำขอลา']) await expect(button(page, name)).toBeDisabled();
    for (const left of [/ไม่ตรงกับวันลา/, /ไม่ตรงกับบัญชี/]) await expect(page.getByText(left).filter({ visible: true })).toHaveCount(0);
    answer();
    await expect(text(page, /ไม่ตรงกับบัญชี/)).toBeVisible();
    await expect(button(page, 'เปลี่ยน')).toBeEnabled();
    await expect(button(page, 'ส่งคำขอลา')).toBeDisabled();
  });

  test('ส่งแล้วบอกว่าส่งแล้ว เริ่มใบใหม่แล้วกลับออกมา ข้อความเดิมไม่ค้าง', async ({ page }) => {
    await start(page, { api: replies({ 'POST /leave-requests/preview': read, 'POST /leave-requests': { id: 'l1', status: 'pending', ocrStatus: 'pending' } }) });
    await open(page);
    await choose(page);
    await attach(page);
    await button(page, 'ส่งคำขอลา').click();
    await expect(text(page, 'ส่งคำขอลาแล้ว')).toBeVisible();
    await button(page, 'ยื่นคำขอลา').click();
    await button(page, 'ย้อนกลับ').click();
    await expect(button(page, 'ยื่นคำขอลา')).toBeVisible();
    await expect(page.getByText('ส่งคำขอลาแล้ว').filter({ visible: true })).toHaveCount(0);
  });

  test('ส่งแล้วออกไปแท็บอื่น กลับมาข้อความไม่ค้าง แต่ถ้าส่งเสร็จตอนอยู่แท็บอื่น กลับมาต้องเห็น', async ({ page }) => {
    let answer = () => {};
    const api = await start(page, { api: replies({ 'POST /leave-requests/preview': read, 'POST /leave-requests': { id: 'l1', status: 'pending', ocrStatus: 'pending' } }) });
    const send = async () => { await choose(page); await attach(page); await button(page, 'ส่งคำขอลา').click(); };
    const notice = page.getByText('ส่งคำขอลาแล้ว').filter({ visible: true });
    await open(page);
    await send();
    await expect(notice).toHaveCount(1);
    await tab(page, 'ตารางเรียน').click();
    await tab(page, 'การลา').click();
    await expect(button(page, 'ยื่นคำขอลา')).toBeVisible();
    await expect(notice).toHaveCount(0);

    api['POST /leave-requests'] = (route: Route) => { answer = () => void json(route, { id: 'l2', status: 'pending', ocrStatus: 'pending' }); };
    await button(page, 'ยื่นคำขอลา').click();
    await send();
    await button(page, 'ย้อนกลับ').click();
    await tab(page, 'ตารางเรียน').click();
    answer();
    await page.clock.runFor(1000);
    await tab(page, 'การลา').click();
    await expect(notice).toHaveCount(1);
  });

  test('วันสิ้นสุดลาเลือกก่อนวันเริ่มไม่ได้ เลือกวันเริ่มก่อนเสมอ ล้างวันที่ได้', async ({ page }) => {
    const empty = { ...read, documentDetails: { facility: 'คลินิกตัวอย่าง', documentDate: '', leaveStartDate: '', leaveEndDate: '' } };
    await start(page, { api: replies({ 'POST /leave-requests/preview': empty }) });
    await open(page);
    await choose(page);
    await attach(page);
    const end = button(page, /^วันสิ้นสุดลา/), day = (number: number) => button(page, new RegExp(` ${number} ธันวาคม`));
    await expect(button(page, 'วันสิ้นสุดลา, เลือกวันเริ่มก่อน')).toBeDisabled();
    // วันเริ่มเลือกวันไหนก็ได้
    await button(page, 'วันเริ่มลา, เลือกวันที่').click();
    await expect(day(1)).toBeVisible();
    await day(22).click();
    await expect(button(page, /^วันเริ่มลา, 22 ธ/)).toBeVisible();
    await expect(day(22)).toHaveCount(0);
    await end.click();
    await expect(day(22)).toBeVisible();
    await expect(day(21)).toHaveCount(0);
    await day(26).click();
    await expect(button(page, /^วันสิ้นสุดลา, 26 ธ/)).toBeVisible();
    await end.click();
    await button(page, 'ล้างวันที่').click();
    await expect(button(page, 'วันสิ้นสุดลา, เลือกวันที่')).toBeEnabled();
  });

  test('รายการใบลาบอกกลุ่ม คาบสอบ และคาบที่ถูกลบ กดแล้วเห็นเฉพาะข้อมูลที่มี', async ({ page }) => {
    const gone = leaveRequest('l2', 'pending', sessions[0]);
    await start(page, { api: replies({ 'GET /leave-requests/mine': [
      { ...leaveRequest('l1', 'rejected', sessions[1]), reviewNote: 'เอกสารไม่ชัด', documentDetails: { facility: 'คลินิกตัวอย่าง', documentDate: '', leaveStartDate: '2026-12-24', leaveEndDate: '' } },
      { ...gone, ocrStatus: 'pending', session: { ...gone.session, cancelled: true } },
    ] }) });
    await tab(page, 'การลา').click();
    await expect(text(page, /^CE401, สอบ$/)).toBeVisible();
    await expect(text(page, /^CE360 กลุ่ม 001$/)).toBeVisible();
    await expect(button(page, /CE360,/)).toContainText('คาบนี้ถูกลบแล้ว');
    await expect(button(page, /CE401,/)).not.toContainText('คาบนี้ถูกลบแล้ว');
    await button(page, /CE401,/).click();
    for (const shown of ['เอกสารไม่ชัด', 'คลินิกตัวอย่าง', 'วันเริ่มลา', 'ส่งเมื่อ']) await expect(text(page, shown)).toBeVisible();
    for (const absent of ['วันที่ออกเอกสาร', 'วันสิ้นสุดลา', 'หลักฐานการลา']) await expect(page.getByText(absent, { exact: true }).filter({ visible: true })).toHaveCount(0);
    await button(page, /CE360,/).click();
    await expect(text(page, 'หลักฐานการลา')).toBeVisible();
  });

  test('โหลดรายการไม่ได้ กลับมาหน้าการลาอีกครั้งแล้วโหลดได้ ข้อความเตือนหายไป', async ({ page }) => {
    const api = await start(page);
    await tab(page, 'การลา').click();
    await expect(button(page, 'ยื่นคำขอลา')).toBeEnabled();
    const loaded = api['GET /leave-requests/sessions'];
    await tab(page, 'บัญชี').click();
    api['GET /leave-requests/sessions'] = fail(503, 'DB_UNAVAILABLE', 'ระบบไม่พร้อม ลองใหม่');
    await page.clock.runFor(31_000);
    await tab(page, 'การลา').click();
    await expect(text(page, 'ระบบไม่พร้อม ลองใหม่')).toBeVisible();
    await tab(page, 'บัญชี').click();
    api['GET /leave-requests/sessions'] = loaded;
    await page.clock.runFor(31_000);
    await tab(page, 'การลา').click();
    await expect(button(page, 'ยื่นคำขอลา')).toBeEnabled();
    await expect(page.getByText('ระบบไม่พร้อม ลองใหม่')).toHaveCount(0);
  });
});

test.describe('วิชาจากตารางที่อัปโหลด', () => {
  const mine = timetable.rows[0];
  const openCourse = async (page: Page, rows: unknown[], more: Record<string, unknown> = {}) => {
    const api = await start(page, { api: replies({ 'GET /me/timetable': { ...timetable, rows }, ...more }) });
    await tab(page, 'รายวิชา').click();
    await button(page, /GE101/).click();
    await expect(text(page, 'เข้าร่วมรายวิชานี้ก่อน จึงจะเห็นผลเข้าเรียน')).toBeVisible();
    return api;
  };

  test('ในรายการเห็นชื่อวิชา ไม่มีชื่อบอกว่ายังไม่ระบุ', async ({ page }) => {
    await start(page, { api: replies({ 'GET /me/timetable': { ...timetable, rows: [mine, { ...mine, courseCode: 'GE102', courseName: '' }] } }) });
    await tab(page, 'รายวิชา').click();
    await expect(button(page, /GE101/)).toContainText('ภาษาอังกฤษ');
    await expect(button(page, /GE102/)).toContainText('ยังไม่ระบุชื่อวิชา');
  });

  test('เปิดหน้าวิชาตอนระบบล่ม บอกและกดลองใหม่ได้ ไม่บอกว่าไม่พบวิชา', async ({ page }) => {
    const api = await start(page);
    await tab(page, 'รายวิชา').click();
    await expect(button(page, /GE101/)).toBeVisible();
    const loaded = api['GET /me/studies'];
    api['GET /me/studies'] = fail(503, 'DB_UNAVAILABLE', 'ระบบไม่พร้อม ลองใหม่');
    await page.clock.runFor(31_000);
    await button(page, /GE101/).click();
    await expect(text(page, 'ระบบไม่พร้อม ลองใหม่')).toBeVisible();
    await expect(page.getByText('ไม่พบรายวิชา')).toHaveCount(0);
    api['GET /me/studies'] = loaded;
    await button(page, 'ลองใหม่').click();
    await expect(page.getByText('ระบบไม่พร้อม ลองใหม่')).toHaveCount(0);
    await expect(text(page, 'เข้าร่วมรายวิชานี้ก่อน จึงจะเห็นผลเข้าเรียน')).toBeVisible();
  });

  test('เรียนสองวันเห็นครบทั้งสองวัน ช่องที่ไม่รู้บอกว่ายังไม่ระบุ', async ({ page }) => {
    await openCourse(page, [mine, { ...mine, weekday: 2, startTime: '', endTime: '', roomName: '', teacherName: '' }]);
    await expect(text(page, /^GE101 กลุ่ม 002, จากตารางที่อัปโหลด$/)).toBeVisible();
    for (const shown of ['วันศุกร์', /13:00–15:00, .*201/, 'วันอังคาร', /ยังไม่ระบุเวลา, ยังไม่ระบุห้อง/, 'ยังไม่ระบุอาจารย์', 'อ. ทดสอบ']) await expect(text(page, shown)).toBeVisible();
  });

  test('กดเข้าร่วมซ้ำระหว่างรอไม่ได้ ไม่พบวิชาแล้วบอกเหตุผล กดใหม่แล้วเหตุผลเดิมหาย', async ({ page }) => {
    let turns = 0, answer = () => {};
    await openCourse(page, [mine], { 'POST /me/timetable/enroll': (route: Route) => { turns++; answer = () => void json(route, { results: [{ index: 0, status: 'unmatched', message: 'ยังไม่พบวิชานี้ในระบบ' }] }); } });
    const join = page.getByRole('button', { name: /เข้าร่วม/ }).filter({ visible: true }).first();
    await join.click();
    await expect(join).toBeDisabled();
    answer();
    await expect(text(page, 'ยังไม่พบวิชานี้ในระบบ')).toBeVisible();
    await expect(join).toBeEnabled();
    await join.click();
    await expect(page.getByText('ยังไม่พบวิชานี้ในระบบ')).toHaveCount(0);
    answer();
    await expect(text(page, 'ยังไม่พบวิชานี้ในระบบ')).toBeVisible();
    await expect.poll(() => turns).toBe(2);
  });

  test('ตารางถูกลบจากเครื่องอื่นแล้ว วิชาจากตารางหายจากรายวิชา', async ({ page }) => {
    const api = await openCourse(page, [mine]);
    await button(page, 'ย้อนกลับ').click();
    await tab(page, 'บัญชี').click();
    api['GET /me/timetable'] = null;
    await page.clock.runFor(31_000);
    await tab(page, 'รายวิชา').click();
    await expect(page.getByRole('button', { name: /GE101/ }).filter({ visible: true })).toHaveCount(0);
    // ไม่มีวิชาจากตารางแล้ว หัวข้อก็ไม่ค้าง
    await expect(page.getByText('จากตารางที่อัปโหลด', { exact: true }).filter({ visible: true })).toHaveCount(0);
  });
});

test('จัดการตาราง ลบแล้วเริ่มใหม่จากศูนย์ ระหว่างลบกดอย่างอื่นไม่ได้', async ({ page }) => {
  let answer = () => {};
  const api = await start(page, { api: replies({ 'DELETE /me/timetable': (route: Route) => { answer = () => { api['GET /me/timetable'] = null; void json(route, null); }; } }) });
  await allowFiles(page);
  await tab(page, 'บัญชี').click();
  await button(page, 'จัดการตารางเรียน').click();
  page.on('dialog', dialog => void dialog.accept());
  await button(page, 'ลบตารางเรียน').click();
  await expect(text(page, 'กำลังลบตารางเรียน…')).toBeVisible();
  for (const name of ['แก้ไข', 'อัปโหลดใหม่', 'ลบตารางเรียน']) await expect(button(page, name)).toBeDisabled();
  answer();
  await expect(button(page, 'อัปโหลดตารางเรียน')).toBeEnabled();
  await expect(page.getByText(/กำลังลบ|GE101|นักศึกษา ตัวอย่าง/).filter({ visible: true })).toHaveCount(0);
  // ไฟล์ใหม่ที่ยังไม่ได้บันทึก ไม่ขึ้นว่าบันทึกแล้วและไม่มีปุ่มยกเลิกกลับไปของที่ลบ
  api['POST /me/timetable/preview'] = { identity: timetable.identity, ownershipProof: 'proof', rows: timetable.rows, results: [], warnings: ['ตรวจห้องเรียนอีกครั้ง'], savedTimetable: null };
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'อัปโหลดตารางเรียน').click();
  await (await chooser).setFiles(pdf('ตาราง.pdf'));
  await expect(text(page, 'ตรวจห้องเรียนอีกครั้ง')).toBeVisible();
  await expect(button(page, 'บันทึก')).toBeEnabled();
  await expect(page.getByText(/^บันทึกแล้ว|^ยกเลิก$/).filter({ visible: true })).toHaveCount(0);
});
