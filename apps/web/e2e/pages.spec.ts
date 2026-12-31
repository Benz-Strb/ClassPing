import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { fail, json, open } from './site';

// พฤหัสบดี 24 ธ.ค. 2569 เวลา 10:00
const NOW = new Date('2026-12-24T03:00:00Z');
const course = { id: 'c1', code: 'CE360', name: 'การออกแบบระบบฝังตัว', section: '001', teacherId: 't1' };
const rooms = [{ id: 'r1', name: '51106' }, { id: 'r2', name: '593' }];
const teachers = [{ id: 't1', name: 'อ. หนึ่ง', email: 'one@example.test' }, { id: 't2', name: null, email: 'two@example.test' }];
const rules = { lateAfterMin: 15, absentAfterMin: 30, outOfRoomLimitMin: 10 };
// เกณฑ์ของวิชามีจำนวนครั้งที่ขาดและลาได้ด้วย คาบสอบไม่มี
const courseRules = { ...rules, maxMissed: null as number | null };
const at = (day: string, time: string) => `${day}T${time}:00+07:00`;

const dialog = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });
const alertBox = (page: Page | Locator) => page.getByRole('alert').filter({ hasText: /./ });
const select = (form: Locator, name: string) => form.getByRole('combobox', { name: new RegExp(`^${name}`) });
// เลือกในรายการของเรา ไม่ใช่กล่องของเบราว์เซอร์
async function choose(page: Page, field: Locator, option: string) {
  await field.press('Enter');
  await page.locator('.cp-options').getByRole('option', { name: option, exact: true }).click();
}
async function setTime(page: Page, form: Locator, label: string, digits: string) {
  await form.getByRole('button', { name: new RegExp(`^${label} \\d`) }).click();
  await page.keyboard.type(digits);
  await page.keyboard.press('Enter');
}

test.beforeEach(async ({ page }) => { await page.clock.install({ time: NOW }); });

test.describe('exams', () => {
  const exam = (id: string, title: string, onDate: string, start: string, end: string, change: object = {}) =>
    ({ id, title, onDate, start, end, startsAt: at(onDate, start), endsAt: at(onDate, end), room: rooms[0], ...rules, proctors: [], locked: false, ...change });
  const replies = (change: object = {}) => ({
    'GET /courses/c1': course, 'GET /rooms': rooms, 'GET /teachers': teachers, 'GET /courses/c1/rules': courseRules, 'GET /courses/c1/exams': [], ...change,
  });
  const row = (page: Page, title: string) => page.getByRole('listitem').filter({ hasText: title });

  test('a teacher adds an exam over a class only after agreeing to replace it', async ({ context, page }) => {
    const saved = exam('e1', 'สอบกลางภาค', '2027-01-05', '13:00', '15:30', { room: rooms[1], proctors: teachers });
    const api: Record<string, unknown> = replies();
    api['POST /courses/c1/exams'] = (route: Route) => {
      if (!route.request().postDataJSON().replaceClasses) return fail(409, 'REPLACES_CLASS', 'คาบสอบทับคาบเรียนวันอังคาร 13:00')(route);
      api['GET /courses/c1/exams'] = [saved];
      return json(route, saved);
    };
    const sent = await open(context, page, 'teacher', '/courses/c1/exams', api);
    await expect(page.getByText('ยังไม่มีคาบสอบ')).toBeVisible();
    await page.getByRole('button', { name: 'เพิ่มคาบสอบ' }).click();
    const form = dialog(page, 'เพิ่มคาบสอบ');
    // ตั้งต้นที่สัปดาห์หน้า ห้องแรก และเกณฑ์ของวิชา
    await expect(form.getByRole('button', { name: /^วันที่ 31 ธ\.ค\. 2569/ })).toBeVisible();
    await expect(select(form, 'ห้อง')).toHaveValue('r1');
    await expect(form.getByLabel('สายหลัง (นาที)')).toHaveValue('15');
    await expect(form.getByLabel('ขาดหลัง (นาที)')).toHaveValue('30');
    await expect(form.getByLabel('ขาดเมื่อหมดคาบ')).not.toBeChecked();

    await form.getByLabel('ชื่อการสอบ').fill('สอบกลางภาค');
    await form.getByRole('button', { name: /^วันที่/ }).click();
    await page.getByRole('button', { name: 'เดือนถัดไป' }).click();
    await page.getByRole('button', { name: '5 ม.ค. 2570', exact: true }).click();
    await choose(page, select(form, 'ห้อง'), '593');
    await setTime(page, form, 'เริ่ม', '1300');
    await setTime(page, form, 'จบ', '1530');
    await form.getByLabel('ขาดเมื่อหมดคาบ').check();
    await expect(form.getByLabel('ขาดหลัง (นาที)')).toHaveCount(0);
    await form.getByLabel('อ. หนึ่ง').check();
    await form.getByLabel('two@example.test').check();
    await expect(form.getByText('เลือก 2 คน')).toBeVisible();
    await form.getByLabel('อ. หนึ่ง').uncheck();
    const body = { title: 'สอบกลางภาค', date: '2027-01-05', start: '13:00', end: '15:30', roomId: 'r2', lateAfterMin: 15, absentAfterMin: null, outOfRoomLimitMin: 10, proctorIds: ['t2'], replaceClasses: false };

    await form.getByRole('button', { name: 'บันทึก' }).click();
    const ask = dialog(page, 'ให้คาบสอบแทนคาบเรียน?');
    await expect(ask).toContainText('คาบสอบทับคาบเรียนวันอังคาร 13:00');
    await ask.getByRole('button', { name: 'ยกเลิก' }).click();
    await expect(form.getByRole('button', { name: 'บันทึก' })).toBeEnabled();
    await expect(alertBox(form)).toHaveCount(0);
    await expect.poll(() => sent).toEqual([['POST /courses/c1/exams', body]]);

    await form.getByRole('button', { name: 'บันทึก' }).click();
    await ask.getByRole('button', { name: 'ใช้คาบสอบแทน' }).click();
    await expect(page.getByText('เพิ่ม สอบกลางภาค แล้ว')).toBeVisible();
    await expect(form).toBeHidden();
    await expect.poll(() => sent.at(-1)).toEqual(['POST /courses/c1/exams', { ...body, replaceClasses: true }]);
    await expect.poll(() => sent).toHaveLength(3);
    await expect(row(page, 'สอบกลางภาค')).toContainText('คุมสอบ: อ. หนึ่ง, two@example.test');
    await expect(row(page, 'สอบกลางภาค')).toContainText('13:00–15:30, ห้อง 593');
  });

  test('a running exam only lets the teacher change who watches it, a finished one shows its results', async ({ context, page }) => {
    const api: Record<string, unknown> = replies({ 'GET /courses/c1/exams': [
      exam('old1', 'สอบย่อย 1', '2026-11-05', '09:00', '12:00'), exam('old2', 'สอบย่อย 2', '2026-12-24', '07:00', '10:00'),
      exam('now', 'สอบกลางภาค', '2026-12-24', '10:00', '12:00', { locked: true, proctors: [teachers[0]] }),
      exam('next', 'สอบปลายภาค', '2027-01-20', '09:00', '12:00', { absentAfterMin: null }),
    ] });
    api['PATCH /exams/now'] = fail(409, 'PROCTOR_BUSY', 'อาจารย์คนนี้คุมสอบวิชาอื่นอยู่');
    const sent = await open(context, page, 'teacher', '/courses/c1/exams', api);
    await expect(row(page, 'สอบกลางภาค')).toContainText('กำลังสอบ');
    await expect(row(page, 'สอบปลายภาค')).not.toContainText('กำลังสอบ');
    await expect(row(page, 'สอบกลางภาค')).toContainText('ขาดหลัง 30 นาที');
    await expect(row(page, 'สอบปลายภาค')).toContainText('ขาดเมื่อหมดคาบ');
    await expect(row(page, 'สอบปลายภาค')).toContainText('ยังไม่ได้เลือก');
    await expect(row(page, 'สอบกลางภาค').getByRole('button', { name: 'ลบ' })).toHaveCount(0);
    await expect(row(page, 'สอบปลายภาค').getByRole('button', { name: 'ลบ' })).toBeVisible();
    // ที่สอบไปแล้ว ล่าสุดอยู่บน
    const past = page.getByRole('region', { name: 'สอบไปแล้ว' }).getByRole('listitem');
    await expect(past).toHaveText([/สอบย่อย 2/, /สอบย่อย 1/]);
    await expect(past.first().getByRole('link', { name: 'ดูผล' })).toHaveAttribute('href', '/courses/c1/reports?kind=exam&startDate=2026-12-24&endDate=2026-12-24');
    await expect(past.getByRole('button')).toHaveCount(0);

    await row(page, 'สอบกลางภาค').getByRole('button', { name: 'เปลี่ยนคนคุมสอบ' }).click();
    const form = dialog(page, 'เปลี่ยนคนคุมสอบ');
    await expect(form.getByText('กล้องเริ่มเช็กชื่อแล้ว แก้ได้แค่คนคุมสอบ')).toBeVisible();
    await expect(form.getByLabel('ชื่อการสอบ')).toHaveCount(0);
    await expect(form.getByLabel('อ. หนึ่ง')).toBeChecked();
    await form.getByLabel('two@example.test').check();
    await form.getByRole('button', { name: 'บันทึก' }).click();
    await expect(alertBox(form)).toHaveText('อาจารย์คนนี้คุมสอบวิชาอื่นอยู่');
    await expect(form.getByLabel('two@example.test')).toBeChecked();
    api['PATCH /exams/now'] = {};
    await form.getByRole('button', { name: 'บันทึก' }).click();
    await expect(page.getByText('แก้ สอบกลางภาค แล้ว')).toBeVisible();
    await expect.poll(() => sent.at(-1)).toEqual(['PATCH /exams/now', expect.objectContaining({ title: 'สอบกลางภาค', date: '2026-12-24', start: '10:00', end: '12:00', roomId: 'r1', proctorIds: ['t1', 't2'], replaceClasses: false })]);
    // เปิดอีกครั้งไม่มีข้อความผิดพลาดของรอบก่อน
    await row(page, 'สอบกลางภาค').getByRole('button', { name: 'เปลี่ยนคนคุมสอบ' }).click();
    await expect(form).toBeVisible();
    await expect(alertBox(form)).toHaveCount(0);
  });

  test('each exam lists who missed too many classes to sit it', async ({ context, page }) => {
    const lost = (studentCode: string, fullName: string | null, count: number) => ({ studentCode, fullName, count });
    const api: Record<string, unknown> = replies({
      'GET /courses/c1/rules': { ...courseRules, maxMissed: 3 },
      'GET /courses/c1/exams': [exam('mid', 'สอบกลางภาค', '2026-12-10', '09:00', '12:00'), exam('last', 'สอบปลายภาค', '2027-01-20', '09:00', '12:00')],
      'GET /courses/c1/reports/exam-rights': { max: 3, exams: [{ sessionId: 'mid', students: [] }, { sessionId: 'last', students: [lost('66000001', 'หนึ่ง ทดสอบ', 5), lost('66000002', null, 4)] }] },
      'POST /courses/c1/exams': {},
    });
    const sent = await open(context, page, 'teacher', '/courses/c1/exams', api);
    await expect(row(page, 'สอบกลางภาค')).toContainText('ทุกคนมีสิทธิ์สอบ');
    await row(page, 'สอบปลายภาค').getByRole('button', { name: 'หมดสิทธิ์สอบ 2 คน' }).click();
    const list = dialog(page, 'หมดสิทธิ์สอบ');
    await expect(list).toContainText('สอบปลายภาค พุธ 20 ม.ค.');
    await expect(list).toContainText('ขาดและลาเกิน 3 ครั้ง นับเฉพาะคาบเรียนก่อนวันสอบ');
    await expect(list.getByRole('listitem')).toHaveText([/หนึ่ง ทดสอบ66000001.*5 ครั้ง/, /ยังไม่มีชื่อ66000002.*4 ครั้ง/]);
    await expect(list.getByRole('link', { name: 'ดูผล' }).first()).toHaveAttribute('href', '/courses/c1/reports?kind=class&studentCode=66000001');
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    // เกณฑ์ของวิชาไม่ติดไปกับคาบสอบ
    await page.getByRole('button', { name: 'เพิ่มคาบสอบ' }).click();
    const form = dialog(page, 'เพิ่มคาบสอบ');
    await expect(form.getByLabel('จำกัดจำนวนครั้งที่ขาดและลา')).toHaveCount(0);
    await form.getByLabel('ชื่อการสอบ').fill('สอบย่อย');
    await form.getByRole('button', { name: 'บันทึก' }).click();
    await expect.poll(() => sent.map(([name, body]) => [name, Object.keys(body as object).includes('maxMissed')])).toEqual([['POST /courses/c1/exams', false]]);
  });

  test('exams of a course with no limit never ask who lost the right, and a failed list says so', async ({ context, page }) => {
    const asked: string[] = [];
    const api: Record<string, unknown> = replies({ 'GET /courses/c1/exams': [exam('last', 'สอบปลายภาค', '2027-01-20', '09:00', '12:00')] });
    api['GET /courses/c1/reports/exam-rights'] = (route: Route) => { asked.push('rights'); return fail(503, 'DB_UNAVAILABLE', 'ลองใหม่')(route); };
    await open(context, page, 'teacher', '/courses/c1/exams', api);
    await expect(row(page, 'สอบปลายภาค')).toBeVisible();
    await expect(row(page, 'สอบปลายภาค')).not.toContainText('สิทธิ์สอบ');
    expect(asked).toEqual([]);

    // ตั้งไว้แต่โหลดรายชื่อไม่ได้ ต้องไม่บอกว่าทุกคนมีสิทธิ์
    api['GET /courses/c1/rules'] = { ...courseRules, maxMissed: 3 };
    await page.reload();
    await expect(alertBox(page)).toHaveText('ลองใหม่');
    await expect(row(page, 'สอบปลายภาค')).not.toContainText('สิทธิ์สอบ');
  });

  test('deleting an exam asks first and says why when it fails', async ({ context, page }) => {
    const api: Record<string, unknown> = replies({ 'GET /courses/c1/exams': [exam('next', 'สอบปลายภาค', '2027-01-20', '09:00', '12:00')] });
    api['DELETE /exams/next'] = fail(409, 'EXAM_STARTED', 'คาบสอบเริ่มแล้ว ลบไม่ได้');
    const sent = await open(context, page, 'teacher', '/courses/c1/exams', api);
    const remove = row(page, 'สอบปลายภาค').getByRole('button', { name: 'ลบ' });
    const ask = dialog(page, 'ลบคาบสอบนี้?');
    await remove.click();
    await expect(ask).toContainText('สอบปลายภาค พุธ 20 ม.ค. 09:00–12:00');
    await ask.getByRole('button', { name: 'ยกเลิก' }).click();
    expect(sent).toEqual([]);
    await remove.click();
    await ask.getByRole('button', { name: 'ลบ', exact: true }).click();
    await expect(alertBox(page)).toHaveText('คาบสอบเริ่มแล้ว ลบไม่ได้');
    api['DELETE /exams/next'] = (route: Route) => { api['GET /courses/c1/exams'] = []; return json(route, {}); };
    await remove.click();
    await ask.getByRole('button', { name: 'ลบ', exact: true }).click();
    await expect(page.getByText('ลบ สอบปลายภาค แล้ว')).toBeVisible();
    await expect(page.getByText('ยังไม่มีคาบสอบ')).toBeVisible();
    await expect(alertBox(page)).toHaveCount(0);
  });

  test('a long staff list can be searched by name or email', async ({ context, page }) => {
    const many = [...teachers, ...Array.from({ length: 7 }, (_, index) => ({ id: `x${index}`, name: `อ. ทดสอบ ${index}`, email: `x${index}@example.test` }))];
    await open(context, page, 'teacher', '/courses/c1/exams', replies({ 'GET /teachers': many }));
    await page.getByRole('button', { name: 'เพิ่มคาบสอบ' }).click();
    const form = dialog(page, 'เพิ่มคาบสอบ');
    const staff = form.getByRole('group', { name: 'อาจารย์คุมสอบ' }).getByRole('checkbox');
    await expect(staff).toHaveCount(9);
    await form.getByLabel('อ. ทดสอบ 3').check();
    const search = form.getByRole('searchbox', { name: 'ค้นชื่ออาจารย์' });
    await search.fill(' TWO@ ');
    await expect(staff).toHaveCount(1);
    await staff.check();
    await search.fill('ไม่มีคนนี้');
    await expect(form.getByText('ไม่พบ')).toBeVisible();
    await form.getByRole('button', { name: 'ล้างคำค้น' }).click();
    await expect(staff).toHaveCount(9);
    await expect(form.getByText('เลือก 2 คน')).toBeVisible();
  });
});

test.describe('course schedule', () => {
  const slot = (id: string, weekday: number, startTime: string, endTime: string, room = rooms[0]) =>
    ({ id, courseId: 'c1', weekday, startTime, endTime, roomId: room.id, roomName: room.name, courseCode: 'CE360' });
  const session = (id: string, scheduleId: string | null, onDate: string, start: string, end: string, status: string, change: object = {}) =>
    ({ id, kind: 'class', title: null, scheduleId, courseId: 'c1', roomId: 'r1', roomName: '51106', onDate, startsAt: at(onDate, start), endsAt: at(onDate, end), status, cancelled: false, ...change });
  const override = (scheduleId: string, onDate: string, change: object = {}) => ({ scheduleId, onDate, cancelled: false, roomId: null, startTime: null, endTime: null, ...change });
  const slots = [slot('sun', 0, '09:00', '12:00'), slot('thu', 4, '09:00', '12:00'), slot('fri', 5, '13:00', '15:00'), slot('mon', 1, '09:00', '12:00', rooms[1])];
  const replies = (change: object = {}) => ({
    'GET /courses/c1': course, 'GET /rooms': rooms, 'GET /courses/c1/schedules': slots, 'GET /courses/c1/sessions': [], 'GET /courses/c1/overrides': [], ...change,
  });
  const week = (page: Page) => page.getByRole('region', { name: 'คาบใน 7 วันนี้' }).getByRole('listitem');
  const regular = (page: Page) => page.getByRole('region', { name: 'ตารางประจำ' }).getByRole('listitem');

  test('the next seven days show running, moved, cancelled and replaced classes in order', async ({ context, page }) => {
    const asked: string[] = [];
    const api: Record<string, unknown> = replies({
      'GET /courses/c1/overrides': [override('mon', '2026-12-28', { cancelled: true }), override('fri', '2026-12-25', { startTime: '14:00' })],
      'GET /courses/c1/sessions': (route: Route) => {
        asked.push(new URL(route.request().url()).search);
        return json(route, [
          session('exam', null, '2026-12-27', '10:00', '11:00', 'upcoming', { kind: 'exam', title: 'สอบย่อย' }),
          session('moved', 'fri', '2026-12-25', '14:00', '15:00', 'upcoming'),
          session('live', 'thu', '2026-12-24', '09:00', '12:00', 'live'),
          session('gone', 'mon', '2026-12-28', '09:00', '12:00', 'upcoming', { cancelled: true }),
        ]);
      },
    });
    await open(context, page, 'teacher', '/courses/c1/schedule', api);
    await expect(week(page)).toHaveText([/09:00–12:00, ห้อง 51106/, /14:00–15:00/, /แทนด้วยคาบสอบ09:00–12:00/, /สอบย่อย/, /งดสอน09:00–12:00/]);
    expect(new Set(asked)).toEqual(new Set(['?from=2026-12-24&to=2026-12-30']));
    const [live, moved, replaced, exam, cancelled] = await week(page).all();
    // เริ่มเรียนแล้วเปลี่ยนเวลาไม่ได้ งดได้อย่างเดียว
    await expect(live).toContainText('กำลังเรียน');
    await expect(live.getByRole('button')).toHaveText(['งดคาบนี้']);
    await expect(moved).toContainText('เปลี่ยนแล้ว');
    await expect(moved).not.toContainText('กำลังเรียน');
    await expect(moved.getByRole('button')).toHaveText(['ใช้ตามเดิม', 'เปลี่ยน', 'งดคาบนี้']);
    await expect(replaced.getByRole('button')).toHaveCount(0);
    await expect(exam.getByRole('button')).toHaveCount(0);
    await expect(cancelled.getByRole('button')).toHaveText(['ยกเลิกงด']);
    // วันจันทร์มาก่อน อาทิตย์อยู่ท้าย
    await expect(regular(page)).toHaveText([/ทุกวันจันทร์/, /ทุกวันพฤหัสบดี/, /ทุกวันศุกร์/, /ทุกวันอาทิตย์/]);
  });

  test('an exam replaces only the class it overlaps', async ({ context, page }) => {
    // สอบ 10:00–11:00 วันอาทิตย์: คาบที่ติดกันพอดี คาบที่งดไว้ และคาบที่ย้ายหนีแล้วไม่นับว่าถูกแทน
    await open(context, page, 'teacher', '/courses/c1/schedule', replies({
      'GET /courses/c1/schedules': [slot('over', 0, '09:00', '12:00'), slot('before', 0, '08:00', '10:00'), slot('after', 0, '11:00', '12:00'), slot('off', 0, '10:00', '11:30'), slot('away', 0, '10:15', '10:45'), slot('other', 6, '10:00', '11:00')],
      'GET /courses/c1/overrides': [override('off', '2026-12-27', { cancelled: true }), override('away', '2026-12-27', { startTime: '15:00', endTime: '16:00' })],
      'GET /courses/c1/sessions': [session('exam', null, '2026-12-27', '10:00', '11:00', 'upcoming', { kind: 'exam', title: 'สอบย่อย' })],
    }));
    await expect(week(page)).toHaveText([/แทนด้วยคาบสอบ09:00–12:00/, /สอบย่อย/, /งดสอน10:00–11:30/]);
  });

  test('a teacher adds, edits and deletes a weekly class', async ({ context, page }) => {
    const api: Record<string, unknown> = replies({ 'GET /courses/c1/schedules': [] });
    api['POST /courses/c1/schedules'] = fail(409, 'ROOM_BUSY', 'ห้อง 593 มีคาบอื่นอยู่แล้ว');
    const sent = await open(context, page, 'teacher', '/courses/c1/schedule', api);
    await expect(page.getByText('ยังไม่มีตารางประจำ')).toBeVisible();
    await expect(page.getByText('ไม่มีคาบใน 7 วันนี้')).toBeVisible();
    await page.getByRole('button', { name: 'เพิ่มคาบ' }).click();
    const form = dialog(page, 'เพิ่มคาบประจำ');
    await expect(select(form, 'วัน').locator('option')).toHaveText(['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์']);
    await expect(select(form, 'ห้อง')).toHaveValue('r1');
    await choose(page, select(form, 'วัน'), 'อาทิตย์');
    await choose(page, select(form, 'ห้อง'), '593');
    await setTime(page, form, 'จบ', '1130');
    await form.getByRole('button', { name: 'บันทึก' }).click();
    await expect(alertBox(form)).toHaveText('ห้อง 593 มีคาบอื่นอยู่แล้ว');
    const added = slot('new', 0, '09:00', '11:30', rooms[1]);
    api['POST /courses/c1/schedules'] = (route: Route) => { api['GET /courses/c1/schedules'] = [added]; return json(route, added); };
    await form.getByRole('button', { name: 'บันทึก' }).click();
    await expect(page.getByText('เพิ่มคาบแล้ว')).toBeVisible();
    await expect.poll(() => sent.at(-1)).toEqual(['POST /courses/c1/schedules', { weekday: 0, startTime: '09:00', endTime: '11:30', roomId: 'r2' }]);

    await regular(page).getByRole('button', { name: 'แก้ไข' }).click();
    const edit = dialog(page, 'แก้คาบประจำ');
    await expect(select(edit, 'วัน')).toHaveValue('0');
    await expect(alertBox(edit)).toHaveCount(0);
    await choose(page, select(edit, 'วัน'), 'ศุกร์');
    api['PATCH /schedules/new'] = {};
    await edit.getByRole('button', { name: 'บันทึก' }).click();
    await expect(page.getByText('แก้ตารางแล้ว')).toBeVisible();
    await expect.poll(() => sent.at(-1)).toEqual(['PATCH /schedules/new', { weekday: 5, startTime: '09:00', endTime: '11:30', roomId: 'r2' }]);

    const count = sent.length;
    await regular(page).getByRole('button', { name: 'ลบ' }).click();
    const ask = dialog(page, 'ลบคาบประจำนี้?');
    await expect(ask).toContainText('ทุกวันอาทิตย์ 09:00–11:30');
    await ask.getByRole('button', { name: 'ยกเลิก' }).click();
    await expect.poll(() => sent).toHaveLength(count);
    api['DELETE /schedules/new'] = (route: Route) => { api['GET /courses/c1/schedules'] = []; return json(route, {}); };
    await regular(page).getByRole('button', { name: 'ลบ' }).click();
    await ask.getByRole('button', { name: 'ลบ', exact: true }).click();
    await expect(page.getByText('ลบคาบประจำแล้ว')).toBeVisible();
    await expect(page.getByText('ยังไม่มีตารางประจำ')).toBeVisible();
  });

  test('a teacher moves or cancels one class and can put it back', async ({ context, page }) => {
    const api: Record<string, unknown> = replies({
      'GET /courses/c1/sessions': [session('live', 'thu', '2026-12-24', '09:00', '12:00', 'live'), session('fri', 'fri', '2026-12-25', '13:00', '15:00', 'upcoming')],
      'PUT /schedules/fri/overrides/2026-12-25': {}, 'PUT /schedules/thu/overrides/2026-12-24': {}, 'DELETE /schedules/fri/overrides/2026-12-25': {},
    });
    const sent = await open(context, page, 'teacher', '/courses/c1/schedule', api);
    const [live, friday] = [week(page).nth(0), week(page).nth(1)];
    await expect(friday.getByRole('button')).toHaveText(['เปลี่ยน', 'งดคาบนี้']);
    await friday.getByRole('button', { name: 'เปลี่ยน' }).click();
    const form = dialog(page, 'เปลี่ยนคาบศุกร์ 25 ธ.ค.');
    await expect(select(form, 'วัน')).toHaveCount(0);
    await choose(page, select(form, 'ห้อง'), '593');
    await setTime(page, form, 'เริ่ม', '1330');
    api['GET /courses/c1/overrides'] = [override('fri', '2026-12-25', { startTime: '13:30' })];
    await form.getByRole('button', { name: 'บันทึก' }).click();
    await expect(page.getByText('เปลี่ยนคาบแล้ว')).toBeVisible();
    await expect.poll(() => sent.at(-1)).toEqual(['PUT /schedules/fri/overrides/2026-12-25', { roomId: 'r2', startTime: '13:30', endTime: '15:00' }]);

    // รอให้หน้าโหลดตารางใหม่ก่อน ค่อยเปลี่ยนข้อมูลจำลอง
    await expect(friday.getByRole('button', { name: 'ใช้ตามเดิม' })).toBeVisible();
    api['GET /courses/c1/overrides'] = [];
    await friday.getByRole('button', { name: 'ใช้ตามเดิม' }).click();
    await expect(page.getByText('ใช้ตามตารางเดิมแล้ว')).toBeVisible();
    await expect.poll(() => sent.at(-1)?.[0]).toBe('DELETE /schedules/fri/overrides/2026-12-25');
    await expect(friday.getByRole('button', { name: 'ใช้ตามเดิม' })).toHaveCount(0);

    // คาบที่เริ่มแล้วเตือนมากกว่า คาบที่ยังไม่เริ่มบอกแค่เวลา
    const ask = dialog(page, 'งดสอนคาบนี้?');
    await friday.getByRole('button', { name: 'งดคาบนี้' }).click();
    await expect(ask).toContainText('ศุกร์ 25 ธ.ค. 13:00–15:00');
    await expect(ask).not.toContainText('คาบนี้เริ่มแล้ว');
    await ask.getByRole('button', { name: 'ยกเลิก' }).click();
    const count = sent.length;
    await live.getByRole('button', { name: 'งดคาบนี้' }).click();
    await expect(ask).toContainText('คาบนี้เริ่มแล้ว ถ้างดจะถูกลบ');
    await expect.poll(() => sent).toHaveLength(count);
    api['GET /courses/c1/sessions'] = [];
    api['GET /courses/c1/overrides'] = [override('thu', '2026-12-24', { cancelled: true })];
    await ask.getByRole('button', { name: 'งดคาบนี้' }).click();
    await expect(page.getByText('งดสอนแล้ว')).toBeVisible();
    await expect.poll(() => sent.at(-1)).toEqual(['PUT /schedules/thu/overrides/2026-12-24', { cancelled: true }]);
    await expect(week(page)).toHaveText([/งดสอน/]);
    api['DELETE /schedules/thu/overrides/2026-12-24'] = fail(409, 'ROOM_BUSY', 'ห้องไม่ว่างแล้ว');
    await week(page).getByRole('button', { name: 'ยกเลิกงด' }).click();
    await expect(alertBox(page)).toHaveText('ห้องไม่ว่างแล้ว');
  });
});

test.describe('camera zones', () => {
  const id = '11111111-2222-4333-8444-555555555555';
  const base = `/admin/cameras/${id}`;
  const camera = { id, roomId: 'r1', roomName: '51106', kind: 'front', lastSeenAt: null, hasToken: true };
  const presets = [{ token: 'p1', name: 'หน้าซ้าย' }, { token: 'p2', name: 'หน้าขวา' }, { token: 'p3', name: 'p3' }];
  const picture = (route: Route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#456"/></svg>' });
  const command = (name: string, type: string, preset: string | null, status: string, change: object = {}) => ({ id: name, type, preset, status, error: null, createdAt: '2026-12-24T03:00:00Z', ...change });
  const replies = (change: object = {}) => ({
    'GET /admin/cameras': [camera], [`GET ${base}/zones`]: { restPreset: null, zones: [] }, [`POST ${base}/setup`]: { setupUntil: '2026-12-24T03:10:00Z' },
    [`GET ${base}/presets`]: { presets, reportedAt: '2026-12-24T03:00:00Z' }, [`GET ${base}/commands`]: [], ...change,
  });
  const zones = (page: Page) => page.locator('ol > li');
  const status = (page: Page) => page.locator('main [aria-live=polite]').first();

  test('the camera can be sent to a zoom, and saving shows that it is working', async ({ context, page }) => {
    const round = { restPreset: null, zones: [{ name: 'แถวหน้า', widePreset: 'p1', zooms: [{ name: 'ซ้าย', preset: 'p2', rect: { x1: 0.1, y1: 0.2, x2: 0.5, y2: 0.6 } }, { name: 'ขวา', preset: '', rect: null }] }] };
    let release = () => {};
    const sent = await open(context, page, 'admin', `${base}/zones`, replies({
      [`GET ${base}/zones`]: round, [`GET ${base}/commands`]: [command('shot', 'snapshot', 'p1', 'delivered')], [`POST ${base}/goto`]: command('go', 'goto', 'p2', 'queued'),
      [`PUT ${base}/zones`]: async (route: Route) => { await new Promise<void>((done) => { release = done; }); return json(route, route.request().postDataJSON()); },
    }));
    const zone = zones(page).first();
    // บอร์ดรับคำสั่งแล้วแต่ภาพยังไม่มา ก็ยังต้องบอกว่ารอ
    await expect(page.getByText('รอภาพจากบอร์ด...')).toBeVisible();
    const go = zone.locator('ul').getByRole('button', { name: 'ไปที่นี่' });
    await expect(go.nth(1)).toBeDisabled();
    await go.first().click();
    await expect.poll(() => sent.filter(([name]) => name.endsWith('/goto'))).toEqual([[`POST ${base}/goto`, { preset: 'p2' }]]);

    await zone.locator('#zoom-0-1-name').fill('ขวาสุด');
    await choose(page, zone.locator('#zoom-0-1-preset'), 'p3');
    await zone.getByRole('button', { name: 'ลบซูม 1 ของโซน 1' }).click();
    await zone.locator('fieldset input').first().fill('0.3');
    await page.getByRole('button', { name: 'บันทึก', exact: true }).click();
    await expect(page.getByRole('button', { name: 'กำลังบันทึก...' })).toBeDisabled();
    release();
    await expect(page.getByText('บันทึกโซนแล้ว')).toBeVisible();
    // พิมพ์ช่องเดียว อีกสามด้านเริ่มจากเต็มภาพ
    await expect.poll(() => sent.at(-1)).toEqual([`PUT ${base}/zones`, { restPreset: null, zones: [{ name: 'แถวหน้า', widePreset: 'p1', zooms: [{ name: 'ขวาสุด', preset: 'p3', rect: { x1: 0.3, y1: 0, x2: 1, y2: 1 } }] }] }]);
  });

  test('an admin takes a picture, draws a zoom frame on it and saves the round', async ({ context, page }) => {
    const api: Record<string, unknown> = replies({ [`POST ${base}/snapshot`]: command('shot', 'snapshot', 'p1', 'queued') });
    const sent = await open(context, page, 'admin', `${base}/zones`, api);
    const saves = () => sent.filter(([name]) => name.startsWith('PUT')).map(([, body]) => body);
    await expect(page.getByRole('heading', { name: 'ตั้งโซน ห้อง 51106' })).toBeVisible();
    await expect(status(page)).toContainText('preset จากกล้อง 3 รายการ อัปเดต 10:00:00');
    await expect(page.getByText('ยังไม่มีโซน กล้องจะเช็กชื่อจากมุมเดียวเหมือนเดิม')).toBeVisible();
    const save = page.getByRole('button', { name: 'บันทึก', exact: true });
    await expect(save).toBeDisabled();
    await page.getByRole('button', { name: 'เพิ่มโซน' }).click();
    await expect(page.getByText('เลือก preset มุมกว้างของโซนนี้ก่อน')).toBeVisible();
    await save.click();
    await expect(alertBox(page)).toHaveText('โซน 1: ใส่ชื่อโซน');
    expect(saves()).toEqual([]);
    const zone = zones(page).first();
    await zone.getByLabel('ชื่อโซน').fill('แถวหน้า');
    await expect(zone.getByRole('button', { name: 'ถ่ายภาพ' })).toBeDisabled();
    await choose(page, zone.getByLabel('มุมกว้าง'), 'หน้าซ้าย (p1)');
    await expect(page.getByText('ยังไม่มีภาพ กด “ถ่ายภาพ” ที่มุมกว้างของโซนนี้')).toBeVisible();

    await zone.getByRole('button', { name: 'ถ่ายภาพ' }).click();
    await expect.poll(() => sent.at(-1)).toEqual([`POST ${base}/snapshot`, { preset: 'p1' }]);
    await expect(page.getByText('รอภาพจากบอร์ด...')).toBeVisible();
    const log = page.getByRole('heading', { name: 'คำสั่งล่าสุด' }).locator('..').getByRole('listitem');
    await expect(log).toHaveText(['ถ่ายภาพ หน้าซ้ายรอบอร์ดตอบ...']);
    api[`GET ${base}/snapshot`] = picture;
    api[`GET ${base}/commands`] = [command('shot', 'snapshot', 'p1', 'done')];
    const photo = page.getByRole('img', { name: 'ภาพนิ่งจากกล้องที่ preset หน้าซ้าย' });
    await expect(photo).toBeVisible();
    await expect(log).toHaveText(['ถ่ายภาพ หน้าซ้ายเสร็จแล้ว']);

    const drag = async (from: [number, number], to: [number, number]) => {
      const box = (await photo.boundingBox())!;
      await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 4 });
      await page.mouse.up();
    };
    await drag([0.2, 0.2], [0.6, 0.6]);
    await expect(alertBox(page)).toHaveText('เลือกซูมที่จะวาดก่อน (ปุ่ม “วาดกรอบ”)');
    await zone.getByRole('button', { name: 'เพิ่มซูม' }).click();
    await expect(page.getByText('ลากบนภาพเพื่อวาดกรอบของ “ซูม 1”')).toBeVisible();
    await drag([0.2, 0.2], [0.205, 0.205]);
    await expect(alertBox(page)).toHaveText('กรอบเล็กเกินไป ลากให้ใหญ่ขึ้น');
    // ลากย้อนจากขวาล่างก็ได้กรอบเดียวกัน
    await drag([0.6, 0.7], [0.2, 0.3]);
    await expect(alertBox(page)).toHaveCount(0);
    const sides = zone.getByRole('spinbutton');
    for (const [index, side] of [0.2, 0.3, 0.6, 0.7].entries()) expect(Math.abs(Number(await sides.nth(index).inputValue()) - side)).toBeLessThan(0.01);
    const frame = page.locator('.border-cp-late').filter({ hasText: 'ซูม 1' });
    const [box, whole] = [(await frame.boundingBox())!, (await photo.boundingBox())!];
    expect(Math.abs((box.x - whole.x) / whole.width - 0.2)).toBeLessThan(0.02);
    expect(Math.abs(box.height / whole.height - 0.4)).toBeLessThan(0.02);

    await save.click();
    await expect(alertBox(page)).toHaveText('โซน 1 ซูม 1: ใส่ชื่อซูม');
    await zone.getByLabel('ชื่อ', { exact: true }).fill('ซ้ายสุด');
    await choose(page, zone.getByLabel('preset ซูม'), 'p3');
    for (const [index, value] of ['0.2', '0.3', '0.6', '0.7'].entries()) await sides.nth(index).fill(value);
    await choose(page, page.getByLabel('preset พัก'), 'หน้าขวา (p2)');
    const round = { restPreset: 'p2', zones: [{ name: 'แถวหน้า', widePreset: 'p1', zooms: [{ name: 'ซ้ายสุด', preset: 'p3', rect: { x1: 0.2, y1: 0.3, x2: 0.6, y2: 0.7 } }] }] };
    api[`PUT ${base}/zones`] = fail(409, 'ZONES_BUSY', 'มีคนแก้โซนอยู่');
    await save.click();
    await expect(alertBox(page)).toHaveText('มีคนแก้โซนอยู่');
    await expect(page.getByText('ยังไม่ได้บันทึก')).toBeVisible();
    api[`PUT ${base}/zones`] = round;
    await save.click();
    await expect(page.getByText('บันทึกโซนแล้ว')).toBeVisible();
    await expect.poll(() => saves()).toEqual([round, round]);
    await expect(page.getByText('ยังไม่ได้บันทึก')).toHaveCount(0);
    await expect(save).toBeDisabled();
  });

  test('zones can be reordered and removed without mixing up their zooms', async ({ context, page }) => {
    const zoom = (name: string) => ({ name, preset: 'p3', rect: { x1: 0, y1: 0, x2: 0.5, y2: 0.5 } });
    const saved = { restPreset: 'เก่า', zones: [{ name: 'หนึ่ง', widePreset: 'p1', zooms: [zoom('ก'), zoom('ข')] }, { name: 'สอง', widePreset: 'p2', zooms: [zoom('ค')] }, { name: 'สาม', widePreset: 'หาย', zooms: [] }] };
    const api: Record<string, unknown> = replies({ [`GET ${base}/zones`]: saved, [`GET ${base}/snapshot`]: picture });
    api[`PUT ${base}/zones`] = (route: Route) => json(route, route.request().postDataJSON());
    const sent = await open(context, page, 'admin', `${base}/zones`, api);
    const names = () => zones(page).evaluateAll((items) => items.filter((item) => item.parentElement!.matches('main ol')).map((item) => (item.querySelector('input') as HTMLInputElement).value));
    await expect.poll(names).toEqual(['หนึ่ง', 'สอง', 'สาม']);
    // preset ที่กล้องไม่มีแล้วยังเห็นว่าเคยตั้งไว้
    await expect(page.getByLabel('preset พัก').locator('option:checked')).toHaveText('เก่า (ไม่พบในกล้อง)');
    await expect(page.getByRole('heading', { name: 'ภาพมุมกว้าง หนึ่ง' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'เลื่อนโซน 1 ขึ้น' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'เลื่อนโซน 3 ลง' })).toBeDisabled();
    await page.getByRole('button', { name: 'เลื่อนโซน 1 ลง' }).click();
    await expect.poll(names).toEqual(['สอง', 'หนึ่ง', 'สาม']);
    // ภาพที่ดูอยู่ตามโซนไปด้วย
    await expect(page.getByRole('heading', { name: 'ภาพมุมกว้าง หนึ่ง' })).toBeVisible();
    await expect(zones(page).filter({ has: page.locator('#zone-1-name') }).getByRole('button', { name: 'กำลังดูภาพ' })).toBeVisible();
    await page.getByRole('button', { name: 'ลบซูม 1 ของโซน 2' }).click();
    await page.locator('#zone-0-name').locator('xpath=ancestor::li[1]').getByRole('button', { name: 'ลบโซน' }).click();
    await expect.poll(names).toEqual(['หนึ่ง', 'สาม']);
    await expect(page.getByRole('heading', { name: 'ภาพมุมกว้าง หนึ่ง' })).toBeVisible();
    await page.getByRole('button', { name: 'บันทึก', exact: true }).click();
    await expect(page.getByText('บันทึกโซนแล้ว')).toBeVisible();
    await expect.poll(() => sent.at(-1)).toEqual([`PUT ${base}/zones`, { restPreset: 'เก่า', zones: [{ ...saved.zones[0], zooms: [zoom('ข')] }, saved.zones[2]] }]);
  });

  test('moving the camera while it is checking attendance asks first', async ({ context, page }) => {
    const api: Record<string, unknown> = replies({ [`GET ${base}/zones`]: { restPreset: 'p2', zones: [] } });
    api[`POST ${base}/goto`] = (route: Route) => route.request().postDataJSON().force ? json(route, command('go', 'goto', 'p2', 'queued')) : fail(409, 'PATROL_ACTIVE', 'กำลังเช็กชื่อ')(route);
    const sent = await open(context, page, 'admin', `${base}/zones`, api);
    const moves = () => sent.filter(([name]) => name.endsWith('/goto')).map(([, body]) => body);
    const go = page.getByRole('button', { name: 'ไปที่นี่' });
    const ask = dialog(page, 'กำลังเช็กชื่ออยู่');
    await expect(page.getByText('ยังไม่ได้สั่งกล้อง')).toBeVisible();
    await go.click();
    await ask.getByRole('button', { name: 'ยกเลิก' }).click();
    await expect(alertBox(page)).toHaveText('ยกเลิกแล้ว กล้องเช็กชื่อต่อตามปกติ');
    expect(moves()).toEqual([{ preset: 'p2' }]);
    await go.click();
    await ask.getByRole('button', { name: 'สั่งเลย' }).click();
    await expect(page.getByText('ไปที่ หน้าขวา')).toBeVisible();
    await expect(alertBox(page)).toHaveCount(0);
    expect(moves()).toEqual([{ preset: 'p2' }, { preset: 'p2' }, { preset: 'p2', force: true }]);
    api[`GET ${base}/commands`] = [command('go', 'goto', 'p2', 'error', { error: 'มอเตอร์ติด' })];
    await expect(page.getByText('ไม่สำเร็จ: มอเตอร์ติด')).toBeVisible();
  });

  for (const [name, change, message] of [
    ['is waiting', { presets: null }, 'รอบอร์ดตอบ...'],
    ['did not answer', { presets: null, job: ['expired'] }, 'บอร์ดไม่ตอบ ตรวจว่าเปิดอยู่และต่อเน็ตได้'],
    ['cannot read the presets', { presets: null, job: ['error', 'รหัสผ่านกล้องผิด'] }, 'บอร์ดอ่านรายการ preset ไม่ได้: รหัสผ่านกล้องผิด'],
    ['has no presets', { presets: [] }, 'กล้องยังไม่มี preset ตั้งในหน้าเว็บของกล้องก่อน'],
  ] as const) {
    test(`the page says when the board ${name}`, async ({ context, page }) => {
      const job = 'job' in change ? change.job : null;
      await open(context, page, 'admin', `${base}/zones`, replies({
        [`GET ${base}/presets`]: { presets: change.presets, reportedAt: null },
        [`GET ${base}/commands`]: job ? [command('read', 'presets', null, job[0], { error: job[1] ?? null })] : [],
      }));
      await expect(status(page)).toContainText(message);
    });
  }

  test('the page keeps asking the board, renews in time and stops for a camera it cannot use', async ({ context, page }) => {
    let asked = 0;
    const api: Record<string, unknown> = replies({ [`GET ${base}/commands`]: (route: Route) => { asked += 1; return json(route, []); } });
    api[`POST ${base}/setup`] = (route: Route) => page.evaluate(() => new Date(Date.now() + 10 * 60_000).toISOString()).then((setupUntil) => json(route, { setupUntil }));
    const sent = await open(context, page, 'admin', `${base}/zones`, api);
    const setups = () => sent.filter(([name]) => name.endsWith('/setup')).length;
    await expect(status(page)).toContainText('preset จากกล้อง 3 รายการ');
    expect(setups()).toBe(1);
    const before = asked;
    await page.clock.runFor(2_100);
    await expect.poll(() => asked).toBeGreaterThan(before);
    expect(setups()).toBe(1);
    await page.clock.fastForward(9 * 60_000);
    await expect.poll(setups).toBe(2);
    await page.getByRole('button', { name: 'อ่าน preset ใหม่' }).click();
    await expect.poll(setups).toBe(3);
    api[`GET ${base}/presets`] = fail(409, 'NOT_CHECKIN_CAMERA', 'กล้องนี้ไม่ใช่กล้องเช็กชื่อ');
    await page.clock.runFor(2_100);
    await expect(alertBox(page)).toHaveText('กล้องนี้ไม่ใช่กล้องเช็กชื่อ');
    await expect(page.getByRole('button', { name: 'อ่าน preset ใหม่' })).toBeDisabled();
    const stopped = asked;
    await page.clock.runFor(10_000);
    expect(asked).toBeLessThanOrEqual(stopped + 1);
  });

  test('a wrong camera link says so without asking the server', async ({ context, page }) => {
    const sent = await open(context, page, 'admin', '/admin/cameras/..%2Fusers/zones', replies());
    await expect(alertBox(page)).toHaveText('ไม่พบกล้อง');
    expect(sent).toEqual([]);
  });
});

test.describe('admin pages', () => {
  test('the camera list tells which cameras are silent and links only the check-in camera to its zones', async ({ context, page }) => {
    const camera = (id: string, roomId: string, kind: string, change: object = {}) => ({ id, roomId, roomName: '', kind, lastSeenAt: null, hasToken: true, ...change });
    const api: Record<string, unknown> = {
      'GET /admin/rooms': [...rooms, { id: 'r3', name: '700' }],
      'GET /admin/cameras': [
        camera('a', 'r1', 'front', { lastSeenAt: '2026-12-24T02:58:00Z' }), camera('b', 'r1', 'door', { lastSeenAt: '2026-12-23T02:00:00Z' }), camera('c', 'r1', 'overview', { hasToken: false }),
        camera('d', 'r2', 'front'),
      ],
    };
    await open(context, page, 'admin', '/admin/cameras', api);
    const first = page.getByRole('region', { name: 'ห้อง 51106' }).getByRole('listitem');
    await expect(first).toHaveText([/^กล้องเช็กชื่อติดต่อล่าสุด 09:58ตั้งโซน$/, /^กล้องประตูติดต่อล่าสุด พุธ 23 ธ\.ค\. 09:00ไม่ติดต่อ$/, /^กล้องภาพรวมส่งแค่ภาพ ดูได้ที่เมนูดูกล้อง$/]);
    await expect(first.getByRole('link', { name: 'ตั้งโซน' })).toHaveAttribute('href', '/admin/cameras/a/zones');
    await expect(page.getByRole('region', { name: 'ห้อง 593' }).getByRole('listitem')).toHaveText([/^กล้องหน้าห้องยังไม่เคยติดต่อไม่ติดต่อ$/]);
    await expect(page.getByText('อีก 1 ห้องยังไม่ติดกล้อง')).toBeVisible();
    // กลับมาติดต่อแล้ว ป้ายหายเองในหนึ่งนาที
    api['GET /admin/cameras'] = [camera('d', 'r2', 'front', { lastSeenAt: '2026-12-24T03:00:30Z' })];
    await page.clock.runFor(61_000);
    await expect(page.getByText('ไม่ติดต่อ', { exact: true })).toHaveCount(0);
    await expect(page.getByText('อีก 2 ห้องยังไม่ติดกล้อง')).toBeVisible();
    api['GET /admin/cameras'] = fail(503, 'DB_UNAVAILABLE', 'ระบบไม่พร้อม');
    await page.clock.runFor(61_000);
    await expect(alertBox(page)).toHaveText('ระบบไม่พร้อม');
    await expect(page.getByRole('region', { name: 'ห้อง 593' })).toBeVisible();
  });

  test('an admin adds a course, corrects its teacher and keeps the list in order', async ({ context, page }) => {
    const user = (id: string, role: string, fullName: string | null) => ({ id, role, fullName, email: `${id}@example.test`, studentId: null, hasFace: false });
    const other = { id: 'c2', code: 'CE500', name: 'โครงงาน', section: null, teacherId: 'old' };
    const api: Record<string, unknown> = {
      'GET /courses': [course, other], 'GET /admin/users': [user('t1', 'teacher', 'อ. หนึ่ง'), user('t2', 'teacher', null), user('old', 'student', 'อดีตอาจารย์')],
      'POST /courses': fail(409, 'COURSE_EXISTS', 'มีวิชานี้แล้ว'),
    };
    const sent = await open(context, page, 'admin', '/admin/courses', api);
    const list = page.getByRole('region', { name: 'รายวิชาทั้งหมด' }).getByRole('listitem');
    await expect(list).toHaveText([/CE360.*กลุ่ม 001, อ\. หนึ่ง/, /CE500.*อดีตอาจารย์บัญชีนี้ไม่ใช่อาจารย์ เลือกผู้สอนใหม่/]);
    await expect(list.first()).not.toContainText('บัญชีนี้ไม่ใช่อาจารย์');
    const search = page.getByRole('searchbox', { name: 'ค้นวิชาหรืออาจารย์' });
    await search.fill('หนึ่ง');
    await expect(list).toHaveCount(1);
    await search.fill('ce5');
    await expect(list).toHaveText([/CE500/]);
    await search.fill('ไม่มี');
    await expect(page.getByText('ไม่พบ', { exact: true })).toBeVisible();
    await search.fill('');

    await page.getByRole('button', { name: 'เพิ่มรายวิชา' }).click();
    const form = dialog(page, 'เพิ่มรายวิชา');
    await form.getByLabel('รหัสวิชา').fill('CE400');
    await form.getByLabel('ชื่อวิชา').fill('เครือข่าย');
    await expect(select(form, 'อาจารย์ผู้สอน').locator('option')).toHaveText(['เลือกอาจารย์', 'อ. หนึ่ง', 't2@example.test']);
    await choose(page, select(form, 'อาจารย์ผู้สอน'), 't2@example.test');
    await form.getByRole('button', { name: 'บันทึก' }).click();
    await expect(alertBox(form)).toHaveText('มีวิชานี้แล้ว');
    api['POST /courses'] = { id: 'c3', code: 'CE400', name: 'เครือข่าย', section: null, teacherId: 't2' };
    await form.getByRole('button', { name: 'บันทึก' }).click();
    await expect(page.getByText('เพิ่มวิชา CE400 แล้ว')).toBeVisible();
    await expect.poll(() => sent.at(-1)).toEqual(['POST /courses', { code: 'CE400', name: 'เครือข่าย', section: '', teacherId: 't2' }]);
    await expect(list).toHaveText([/CE360/, /CE400/, /CE500/]);

    await page.getByRole('button', { name: 'แก้ไขวิชา CE500' }).click();
    const edit = dialog(page, 'แก้ไขรายวิชา');
    // ผู้สอนเดิมไม่ใช่อาจารย์แล้ว ต้องเลือกใหม่ก่อนบันทึก
    await expect(select(edit, 'อาจารย์ผู้สอน')).toHaveValue('');
    await expect(alertBox(edit)).toHaveCount(0);
    await choose(page, select(edit, 'อาจารย์ผู้สอน'), 'อ. หนึ่ง');
    api['PATCH /courses/c2'] = { ...other, teacherId: 't1' };
    await edit.getByRole('button', { name: 'บันทึก' }).click();
    await expect(page.getByText('แก้ไขวิชา CE500 แล้ว')).toBeVisible();
    await expect(list).toHaveCount(3);
    await expect(page.getByText('บัญชีนี้ไม่ใช่อาจารย์ เลือกผู้สอนใหม่')).toHaveCount(0);
  });

  test('the admin home lists the classes of the day and can retry', async ({ context, page }) => {
    const class_ = (id: string, status: string, change: object = {}) => ({ id, kind: 'class', title: null, courseCode: 'CE360', courseName: 'ฝังตัว', roomName: '51106', startsAt: at('2026-12-24', '09:00'), endsAt: at('2026-12-24', '12:00'), status, cameraOpen: false, hasCamera: true, hasDoorCamera: false, canDownload: false, ...change });
    const api: Record<string, unknown> = { 'GET /live/sessions': fail(503, 'DB_UNAVAILABLE', 'ระบบไม่พร้อม') };
    await open(context, page, 'admin', '/', api);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('24 ธันวาคม');
    await expect(page.getByText('โหลดคาบเรียนไม่สำเร็จ')).toBeVisible();
    api['GET /live/sessions'] = [class_('a', 'live'), class_('b', 'upcoming', { kind: 'exam', title: 'สอบกลางภาค', startsAt: at('2026-12-24', '13:00') })];
    await page.getByRole('button', { name: 'ลองใหม่' }).click();
    await expect(page.getByRole('region', { name: 'คาบวันนี้' }).getByRole('listitem')).toHaveText([/^09:00CE360 ฝังตัวห้อง 51106, กำลังเรียน$/, /^13:00CE360 ฝังตัวสอบกลางภาค, ห้อง 51106, ยังไม่เริ่ม$/]);
    await expect(page.getByText('โหลดคาบเรียนไม่สำเร็จ')).toHaveCount(0);
  });
});

test.describe('class camera', () => {
  const day = '2026-12-24';
  const segment = (start: string, minutes: number) => ({ start: at(day, start), duration: minutes * 60 });
  const recording = (start: string, end: string, change: object = {}) => ({
    session: { kind: 'class', title: null, courseCode: 'CE360', courseName: 'ฝังตัว', roomName: '51106', startsAt: at(day, start), endsAt: at(day, end) },
    segments: [], cameras: ['front', 'door'], expiresOn: null, canDownload: true, ...change,
  });
  // ห้องที่เรียนจบแล้ว กล้องหน้าหลุดไป 10 นาที กล้องประตูมีภาพแค่ช่วงแรก
  const recorded = (info: object) => ({
    'GET /sessions/s1/recording': (route: Route) => {
      const camera = new URL(route.request().url()).searchParams.get('camera');
      const segments = camera === 'front' ? [segment('07:00', 10), segment('07:20', 40)] : camera === 'door' ? [segment('07:00', 5)] : [];
      return json(route, { ...info, segments });
    },
    'POST /sessions/s1/recording/link': (route: Route) => json(route, { url: `/media/${route.request().postDataJSON().camera}` }),
  });
  const player = (page: Page) => page.getByRole('region', { name: 'ตัวเล่นกล้อง' });
  const clock = (page: Page) => player(page).locator('span.tabular-nums').filter({ hasText: /^\d\d:\d\d:\d\d$/ }).first();
  const links = (sent: [string, unknown][]) => sent.filter(([name]) => name.endsWith('/link')).map(([, body]) => body as { start: string; duration: number; download: boolean; camera: string });
  // ชี้ที่เวลาบนแถบ คิดจากคาบ 07:00–08:00
  async function point(page: Page, minute: number) {
    const bar = (await page.locator('[data-bar]').first().boundingBox())!;
    return [bar.x + bar.width * minute / 60, bar.y + bar.height / 2] as const;
  }

  test('a finished class plays back, skips the time the camera was off and stops at the end', async ({ context, page }) => {
    const info = recording('07:00', '08:00');
    const sent = await open(context, page, 'teacher', '/live/s1', recorded(info));
    await expect(clock(page)).toHaveText('07:00:00');
    await expect(player(page).getByRole('button', { name: 'คาบจบแล้ว' })).toBeDisabled();
    await expect(player(page).getByRole('button', { name: 'เล่น', exact: true })).toBeVisible();
    // เปิดมาขอภาพของทั้งช่วง กล้องละครั้ง
    await expect.poll(() => links(sent)).toHaveLength(2);
    expect(links(sent).sort((a, b) => b.camera.localeCompare(a.camera))).toEqual([
      { start: '2026-12-24T00:00:00.000Z', duration: 600, download: false, camera: 'front' }, { start: '2026-12-24T00:00:00.000Z', duration: 300, download: false, camera: 'door' },
    ]);

    // กรอด้วยแป้นพิมพ์ ครั้งละ 10 วินาที ไม่ถอยเกินต้นคาบ
    await player(page).focus();
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) await page.keyboard.press(key);
    await expect(clock(page)).toHaveText('07:00:20');
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowLeft');
    await expect(clock(page)).toHaveText('07:00:00');

    // ช่วงที่กล้องหลุดบอกว่าหลุดเวลาไหน แล้วเล่นข้ามไปช่วงที่มีภาพเอง
    const [x, y] = await point(page, 15);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(player(page).getByText('กำลังกรอ').first()).toBeVisible();
    await expect(player(page).getByText('กล้องหลุด 07:10:00–07:20:00')).toBeVisible();
    await expect(clock(page)).toHaveText(/^07:1[45]:/);
    await page.mouse.up();
    await expect(clock(page)).toHaveText(/^07:20:0/);
    await expect(player(page).getByRole('button', { name: 'หยุด', exact: true })).toBeVisible();

    await player(page).getByRole('button', { name: 'หน้าห้อง' }).click();
    await expect(player(page).getByRole('figure')).toHaveCount(1);
    await player(page).getByRole('figure').dblclick();
    await expect(player(page).getByRole('figure')).toHaveCount(2);
    await player(page).getByRole('button', { name: 'ประตู' }).click();
    await expect(player(page).getByRole('figure')).toContainText('กล้องประตู');
    await expect(player(page).getByText('ไม่มีภาพช่วงนี้')).toBeVisible();
  });

  test('a picture that cannot be opened says so, and choosing a time tries again', async ({ context, page }) => {
    const api: Record<string, unknown> = recorded(recording('07:00', '08:00', { cameras: ['front'], canDownload: false }));
    api['POST /sessions/s1/recording/link'] = fail(503, 'MEDIA_DOWN', 'เครื่องเก็บวิดีโอไม่ตอบ');
    const sent = await open(context, page, 'teacher', '/live/s1', api);
    await expect(player(page).getByText('เครื่องเก็บวิดีโอไม่ตอบ')).toBeVisible();
    await expect(player(page).getByRole('combobox', { name: /ดาวน์โหลด/ })).toHaveCount(0);
    await expect(player(page).getByRole('group', { name: 'รูปแบบหน้าจอ' })).toHaveCount(0);
    expect(links(sent)).toHaveLength(1);
    // เปิดไม่ได้แล้วไม่ถามซ้ำเอง
    await page.clock.runFor(5_000);
    expect(links(sent)).toHaveLength(1);
    api['POST /sessions/s1/recording/link'] = (route: Route) => json(route, { url: '/media/front' });
    api['GET /media/front/index.m3u8'] = (route: Route) => route.fulfill({ status: 404, body: '' });
    const [x, y] = await point(page, 30);
    await page.mouse.click(x, y);
    await expect.poll(() => links(sent)).toHaveLength(2);
    expect(links(sent)[1]).toMatchObject({ start: '2026-12-24T00:20:00.000Z', duration: 2400 });
    await expect(player(page).getByText('เครื่องเก็บวิดีโอไม่ตอบ')).toHaveCount(0);
  });

  test('downloading saves one file for each camera that has a picture at that time', async ({ context, page }) => {
    const api: Record<string, unknown> = recorded(recording('07:00', '08:00'));
    for (const camera of ['front', 'door']) api[`GET /media/${camera}`] = (route: Route) => route.fulfill({ body: camera, headers: { 'content-type': 'video/mp4', 'content-disposition': `attachment; filename=${camera}.mp4` } });
    const sent = await open(context, page, 'teacher', '/live/s1', api);
    await expect.poll(() => links(sent)).toHaveLength(2);
    const files: string[] = [];
    page.on('download', (file) => files.push(file.suggestedFilename()));
    const menu = player(page).getByRole('combobox', { name: 'ดาวน์โหลดวิดีโอ เลือกกล้อง' });
    const downloads = () => links(sent).filter(({ download }) => download);
    await choose(page, menu, 'ทั้ง 2 กล้อง (แยกไฟล์)');
    await expect(player(page).getByText(/^กำลังดาวน์โหลด กล้องหน้าห้อง 07:00–07:10, กล้องประตู 07:00–07:05 ถ้าเบราว์เซอร์ถาม/)).toBeVisible();
    await expect.poll(() => files).toEqual(['front.mp4', 'door.mp4']);
    expect(downloads()).toEqual([{ start: '2026-12-24T00:00:00.000Z', duration: 600, download: true, camera: 'front' }, { start: '2026-12-24T00:00:00.000Z', duration: 300, download: true, camera: 'door' }]);

    const [x, y] = await point(page, 40);
    await page.mouse.click(x, y);
    await expect(clock(page)).toHaveText(/^07:[34]\d:/);
    await menu.press('Enter');
    const options = page.locator('.cp-options').getByRole('option');
    await expect(options).toHaveText(['กล้องหน้าห้อง 07:20–08:00', 'กล้องประตู (ไม่มีภาพตรงนี้)', 'ทั้ง 2 กล้อง (แยกไฟล์)']);
    await expect(options.nth(1)).toBeDisabled();
    await options.first().click();
    await expect(player(page).getByText('กำลังดาวน์โหลด กล้องหน้าห้อง 07:20–08:00', { exact: true })).toBeVisible();
    await expect.poll(() => files).toHaveLength(3);
    api['POST /sessions/s1/recording/link'] = fail(410, 'EXPIRED', 'ไฟล์ถูกลบแล้ว');
    await choose(page, menu, 'กล้องหน้าห้อง 07:20–08:00');
    // กล้องหน้าห้องที่เล่นไฟล์จำลองไม่ได้ก็ขอลิงก์ใหม่ จึงอาจขึ้นข้อความเดียวกันบนภาพด้วย
    await expect(player(page).locator('p[aria-live=polite]')).toHaveText('ไฟล์ถูกลบแล้ว');
    await expect(menu).toBeEnabled();
  });

  // ตัวต่อภาพสดจำลอง ต่อติดทันที สั่งให้หลุดได้
  const reader = (route: Route) => route.fulfill({ contentType: 'text/javascript', body: `
    window.readers = [];
    window.MediaMTXWebRTCReader = class {
      constructor(options) { this.options = options; this.closed = false; window.readers.push(this); setTimeout(() => options.onTrack({ streams: [new MediaStream()] }), 0); }
      close() { this.closed = true; }
    };` });

  test('the live picture frames the faces on the right side and lists who they are', async ({ context, page }) => {
    await page.route('**/mediamtx/reader.js', reader);
    const face = (n: number, kind: string, name: string | null, studentCode: string | null) => ({ n, kind, name, studentCode, box: [0.1 * n, 0.2, 0.1 * n + 0.05, 0.4] });
    const api: Record<string, unknown> = {
      'GET /sessions/s1/recording': recording('09:00', '12:00', { cameras: ['front'], canDownload: false, expiresOn: '2027-01-23T00:00:00Z' }),
      'POST /sessions/s1/live': { whepUrl: 'http://127.0.0.1:3211/whep', token: 't', expiresAt: at(day, '12:00'), session: {} },
      'GET /sessions/s1/live/faces': { at: null, mirrored: true, faces: [face(1, 'match', 'กานต์ ดี', '66000001'), face(2, 'review', 'บุญ มา', '66000002'), face(3, 'unknown', null, null)] },
    };
    const sent = await open(context, page, 'teacher', '/live/s1', api);
    const people = page.getByRole('complementary').getByRole('listitem');
    await expect(people).toHaveText([/^1กานต์ ดี66000001$/, /^2บุญ มา66000002, ไม่แน่ใจ$/, /^3ไม่รู้จัก$/]);
    await expect(page.getByText('ไฟล์คาบนี้จะถูกลบตั้งแต่ เสาร์ 23 ม.ค.')).toBeVisible();
    // เว็บแคมกลับซ้ายขวา กรอบจึงอยู่ฝั่งตรงข้ามกับค่าที่ส่งมา
    const frame = player(page).locator('figure .border-2');
    const left = () => frame.first().evaluate((element) => Math.round(parseFloat((element as HTMLElement).style.left)));
    await expect(frame).toHaveCount(3);
    expect(await left()).toBe(85);
    api['GET /sessions/s1/live/faces'] = { at: null, mirrored: false, faces: [face(1, 'match', 'กานต์ ดี', '66000001')] };
    await expect(frame).toHaveCount(1);
    expect(await left()).toBe(10);
    await page.getByLabel('แสดงกรอบบนภาพ').uncheck();
    await expect(frame).toHaveCount(0);
    await expect(people).toHaveCount(1);

    // ภาพหลุดแล้วต่อใหม่เอง ระหว่างนั้นไม่ขึ้นชื่อคนค้าง
    await page.evaluate(() => (window as unknown as { readers: { options: { onError: (text: string) => void } }[] }).readers.at(-1)!.options.onError('connection lost'));
    await expect(player(page).getByText('กำลังต่อใหม่...')).toBeVisible();
    await expect(page.getByText('แสดงเฉพาะตอนดูสด')).toBeVisible();
    await expect(people).toHaveCount(1);
    expect(sent.filter(([name]) => name.endsWith('/live')).length).toBeGreaterThan(1);
  });

  test('a room with an overview camera lists the people seen in the last minute instead of frames', async ({ context, page }) => {
    await page.route('**/mediamtx/reader.js', reader);
    const api: Record<string, unknown> = {
      'GET /sessions/s1/recording': recording('09:00', '12:00', { cameras: ['front'] }),
      'POST /sessions/s1/live': { whepUrl: 'http://127.0.0.1:3211/whep', token: 't', expiresAt: at(day, '12:00'), session: {} },
      'GET /sessions/s1/live/faces': { mode: 'list', at: null, faces: [], recent: [{ kind: 'match', at: '2026-12-24T03:00:05Z', name: 'กานต์ ดี', studentCode: '66000001' }, { kind: 'review', at: '2026-12-24T02:59:40Z', name: null, studentCode: '66000002' }] },
    };
    await open(context, page, 'teacher', '/live/s1', api);
    await expect(page.getByRole('heading', { name: 'เห็นใน 60 วินาทีล่าสุด' })).toBeVisible();
    await expect(page.getByRole('complementary').getByRole('listitem')).toHaveText([/^กานต์ ดี6600000110:00:05$/, /^ยังไม่มีชื่อ66000002, ไม่แน่ใจ09:59:40$/]);
    await expect(page.getByLabel('แสดงกรอบบนภาพ')).toHaveCount(0);
    api['GET /sessions/s1/live/faces'] = { mode: 'list', at: null, faces: [], recent: [] };
    await expect(page.getByText('ยังไม่เห็นใคร')).toBeVisible();
  });

  test('pausing the live picture goes back three seconds, and the class ending switches to playback', async ({ context, page }) => {
    await page.route('**/mediamtx/reader.js', reader);
    const segments = [{ start: at(day, '09:00'), duration: 3600 }];
    await open(context, page, 'teacher', '/live/s1', {
      'GET /sessions/s1/recording': recording('09:00', '10:01', { cameras: ['front'], segments }),
      'POST /sessions/s1/live': { whepUrl: 'http://127.0.0.1:3211/whep', token: 't', expiresAt: at(day, '12:00'), session: {} },
      'GET /sessions/s1/live/faces': { at: null, faces: [] }, 'POST /sessions/s1/recording/link': fail(503, 'MEDIA_DOWN', 'เครื่องเก็บวิดีโอไม่ตอบ'),
    });
    await expect(player(page).getByRole('button', { name: 'สด', exact: true })).toBeVisible();
    await page.clock.pauseAt(new Date('2026-12-24T03:00:10Z'));
    await expect(player(page).getByRole('combobox', { name: 'ความเร็ว' })).toBeDisabled();
    await expect(player(page).getByRole('button', { name: 'สด', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.clock.runFor(1_000);
    await player(page).focus();
    await page.keyboard.press('Space');
    await expect(clock(page)).toHaveText('10:00:08');
    await expect(player(page).getByText('หยุดชั่วคราว')).toBeVisible();
    await expect(player(page).getByRole('combobox', { name: 'ความเร็ว' })).toBeEnabled();
    await player(page).getByRole('button', { name: 'กลับไปสด' }).click();
    await expect(player(page).getByRole('button', { name: 'สด', exact: true })).toBeDisabled();
    await page.clock.runFor(50_000);
    await expect(player(page).getByText('คาบจบแล้ว กดเล่นเพื่อดูย้อนหลัง')).toBeVisible();
    await expect(clock(page)).toHaveText('10:00:30');
    await expect(player(page).getByRole('button', { name: 'เล่น', exact: true })).toBeVisible();
  });

  test('a camera that is not on yet is tried again later, a missing one is not, and a lost one quickly', async ({ context, page }) => {
    await page.route('**/mediamtx/reader.js', reader);
    let tries = 0;
    const refuse = (status: number, code: string, message: string) => (route: Route) => { tries += 1; return fail(status, code, message)(route); };
    const api: Record<string, unknown> = {
      'GET /sessions/s1/recording': recording('09:00', '12:00', { cameras: ['front'] }), 'GET /sessions/s1/live/faces': { at: null, faces: [] },
      'POST /sessions/s1/live': refuse(409, 'NOT_LIVE', 'กล้องเปิดก่อนคาบ 15 นาที'),
    };
    await open(context, page, 'teacher', '/live/s1', api);
    const picture = player(page).getByRole('figure');
    await expect(picture).toContainText('กล้องเปิดก่อนคาบ 15 นาที');
    await expect(picture).not.toContainText('กำลังต่อใหม่...');
    // หยุดนาฬิกาไว้ ข้อความเปลี่ยนแปลว่าคำตอบล่าสุดมาถึงแล้ว นับเวลารอรอบถัดไปจากตรงนี้
    api['POST /sessions/s1/live'] = refuse(409, 'NOT_LIVE', 'กล้องจะเปิด 10:05');
    await page.clock.pauseAt(new Date('2026-12-24T03:01:00Z'));
    await expect(picture).toContainText('กล้องจะเปิด 10:05');
    tries = 0;
    api['POST /sessions/s1/live'] = refuse(503, 'MEDIA_DOWN', 'เครื่องส่งภาพไม่ตอบ');
    await page.clock.runFor(14_000);
    expect(tries).toBe(0);
    await page.clock.runFor(1_000);
    await expect(picture).toContainText('เครื่องส่งภาพไม่ตอบกำลังต่อใหม่...');
    expect(tries).toBe(1);
    api['POST /sessions/s1/live'] = refuse(404, 'NO_CAMERA', 'ห้องนี้ไม่มีกล้องหน้าห้อง');
    await page.clock.runFor(3_000);
    await expect(picture).toContainText('ห้องนี้ไม่มีกล้องหน้าห้อง');
    await expect(picture).not.toContainText('กำลังต่อใหม่...');
    expect(tries).toBe(2);
    await page.clock.runFor(60_000);
    expect(tries).toBe(2);
  });

  test('playing back faster than real time catches up with the live picture', async ({ context, page }) => {
    await page.route('**/mediamtx/reader.js', reader);
    await open(context, page, 'teacher', '/live/s1', {
      'GET /sessions/s1/recording': recording('09:00', '12:00', { cameras: ['front'], segments: [] }), 'GET /sessions/s1/live/faces': { at: null, faces: [] },
      'POST /sessions/s1/live': { whepUrl: 'http://127.0.0.1:3211/whep', token: 't', expiresAt: at(day, '12:00'), session: {} },
    });
    const live = player(page).getByRole('button', { name: 'สด', exact: true });
    await expect(live).toBeVisible();
    await page.clock.pauseAt(new Date('2026-12-24T03:01:00Z'));
    // ถอยไป 20 วินาที แล้วเล่นเร็ว 4 เท่า ตามทันภายในไม่กี่วินาที
    await player(page).focus();
    await page.keyboard.press('Space');
    for (const key of ['ArrowLeft', 'ArrowLeft']) await page.keyboard.press(key);
    await expect(clock(page)).toHaveText('10:00:37');
    await expect(live).toHaveCount(0);
    await choose(page, player(page).getByRole('combobox', { name: 'ความเร็ว' }), '4x');
    await player(page).getByRole('button', { name: 'เล่น', exact: true }).click();
    await page.clock.runFor(3_000);
    await expect(live).toHaveCount(0);
    await page.clock.runFor(6_000);
    await expect(live).toBeVisible();
    await expect(player(page).getByText('ตามทันภาพสดแล้ว')).toBeVisible();
  });
});

test.describe('teacher home and check-in', () => {
  const day = '2026-12-24';
  const time = (value: string) => at(day, value);
  const view = (id: string, start: string, end: string, change: object = {}) => ({ id, kind: 'class', title: null, scheduleId: null, courseId: 'c1', roomId: 'r1', roomName: '51106', onDate: day, startsAt: time(start), endsAt: time(end), status: 'live', cancelled: false, ...change });
  const none = { totalSeconds: 0, minutes: 0, label: null, trips: [] };
  const row = (studentCode: string, fullName: string | null, status: string | null, seen: string | null, change: object = {}) =>
    ({ studentCode, fullName, faceEnrolled: true, status, absentByTime: false, firstSeenAt: seen && time(seen), confidence: null, imageUrl: null, updatedBy: null, reviewReason: null, outOfRoom: none, ...change });
  const trip = (id: string, out: string, back: string | null, seconds: number, change: object = {}) => ({ id, outAt: time(out), backAt: back && time(back), backBy: null, seconds, brief: false, imageUrl: null, suggestedBackAt: null, ...change });
  const rows = [
    row('66000001', 'นางสาวกานต์ ดี', 'present', '08:55'), row('66000002', 'บุญ มา', 'late', '09:20'),
    row('66000003', 'เจน รัก', 'pending', '09:05', { confidence: 0.624 }), row('66000004', null, null, null),
    row('66000005', 'เอก ชัย', 'present', '09:02', { outOfRoom: { totalSeconds: 600, minutes: 10, label: 'out_now', trips: [trip('x1', '09:50', null, 600), trip('x2', '09:30', '09:30', 5, { brief: true })] } }),
    row('66000006', 'ฟ้า ใส', 'leave', null),
  ];
  const class_ = (session: object, change: object = {}) => ({ session: { ...view('s1', '09:00', '12:00'), outOfRoomLimitMin: 10, recorded: true, ...session }, rows, unknown: [], tripReviews: [], unknownTrips: [], ...change });
  const replies = (change: object = {}) => ({
    'GET /courses': [course], 'GET /courses/c1': course, 'GET /live/sessions': [], 'GET /leave-requests/pending': [], 'GET /rooms': rooms, 'GET /courses/c1/schedules': [], 'GET /courses/c1/overrides': [],
    'GET /courses/c1/rules': courseRules, 'GET /courses/c1/students': [{ studentCode: '66000003', fullName: 'เจน รัก', hasLoggedIn: true, faceEnrolled: true, faceImageUrl: null }],
    'GET /courses/c1/sessions': [view('s0', '07:00', '08:30', { status: 'ended' }), view('s1', '09:00', '12:00')], 'GET /sessions/s1/attendance': class_({}), ...change,
  });
  const today = (page: Page) => page.getByRole('region', { name: course.name });
  const review = (page: Page) => page.getByRole('region', { name: /^ตรวจใบหน้า/ });

  test('the home page draws who came in and who is out of the running class', async ({ context, page }) => {
    await open(context, page, 'teacher', '/', replies());
    // คาบแรกจบแล้ว คาบที่กำลังเรียนมาก่อน
    await expect(today(page).getByRole('link', { name: 'เปิดรายชื่อ' })).toHaveAttribute('href', '/courses/c1/checkin/s1');
    const chart = today(page).getByRole('img', { name: 'เข้าห้องแล้ว 4 คน' });
    const dots = chart.locator('[data-tip]');
    await expect(dots).toHaveCount(4);
    const people = await dots.evaluateAll((items) => items.map((item) => ({ tip: item.getAttribute('data-tip')!.replace('\n', ' '), left: parseFloat((item as HTMLElement).style.left), text: item.textContent })));
    expect(people.map(({ tip, text }) => `${text} ${tip}`).sort()).toEqual(['? เจน รัก เข้า 09:05', 'ก นางสาวกานต์ ดี เข้า 08:55', 'บ บุญ มา เข้า 09:20', 'อ เอก ชัย เข้า 09:02'].sort());
    const place = (name: string) => people.find(({ tip }) => tip.includes(name))!.left;
    expect(place('กานต์')).toBeLessThan(place('เอก'));
    expect(place('เจน')).toBeLessThan(place('บุญ'));
    await expect(chart.getByText('หลัง 09:15 นับสาย')).toBeVisible();
    await expect(chart.getByText('10:00', { exact: true })).toBeVisible();
    // แสดงเฉพาะรอบที่ออกไปจริง ไม่นับที่ออกแล้วกลับทันที
    await expect(today(page).getByRole('list', { name: 'คนที่ออกนอกห้อง' }).getByRole('listitem')).toHaveText(['เอก ออกไป 10 นาที']);
    await expect(today(page).getByRole('link', { name: 'ดูคนที่อยู่นอกห้องตอนนี้ 1 คน' })).toHaveAttribute('href', '/courses/c1/checkin/s1?show=out');
  });

  test('before the class the home page tells when it starts, then switches to the counts by itself', async ({ context, page }) => {
    const waiting = rows.map((item) => ({ ...item, status: null, firstSeenAt: null, outOfRoom: none }));
    await open(context, page, 'teacher', '/', replies({
      'GET /courses/c1/sessions': [view('s1', '10:01', '12:00', { status: 'upcoming' })], 'GET /sessions/s1/attendance': class_({ status: 'upcoming', startsAt: time('10:01') }, { rows: waiting }),
    }));
    await expect(today(page).getByText('เริ่ม 10:01, นักศึกษา 6 คน')).toBeVisible();
    await expect(today(page).getByRole('link', { name: 'ดูกล้อง' })).toHaveCount(0);
    await page.clock.runFor(61_000);
    await expect(today(page).getByText('/ 6 คน')).toBeVisible();
    await expect(today(page).getByText('เริ่ม 10:01, นักศึกษา 6 คน')).toHaveCount(0);
    await expect(today(page).getByRole('link', { name: 'ดูกล้อง' })).toHaveAttribute('href', '/live/s1');
    await expect(today(page).getByRole('img')).toHaveCount(0);
  });

  test('the home page puts the students who miss most first, from every course', async ({ context, page }) => {
    const second = { ...course, id: 'c2', code: 'CE401', name: 'เครือข่าย' };
    const pupil = (studentCode: string, fullName: string | null, statuses: string[]) => ({
      studentCode, fullName, userId: null, totalSessions: statuses.length, attendanceRate: 0, outOfRoomSeconds: 0,
      counts: { present: 0, late: 0, leave: 0, pending: 0, absent: statuses.filter((status) => status === 'absent').length, total: statuses.length },
      sessions: statuses.map((status, index) => ({ sessionId: `x${index}`, onDate: `2026-12-0${index + 1}`, startsAt: time('09:00').replace('24T', `0${index + 1}T`), endsAt: '', kind: 'class', title: null, status })),
    });
    const report = (students: object[]) => ({ course, summary: { totalSessions: 0, totalStudents: 0, counts: {}, attendanceRate: 0 }, sessions: [], students });
    await open(context, page, 'teacher', '/', replies({
      'GET /courses': [course, second], 'GET /courses/c2/sessions': [],
      'GET /courses/c1/reports/attendance': report([pupil('66000001', 'ขาดประปราย', ['absent', 'absent', 'absent', 'present']), pupil('66000002', 'มาปกติ', ['present', 'absent'])]),
      'GET /courses/c2/reports/attendance': report([pupil('66000003', null, ['present', 'absent', 'absent']), pupil('66000004', 'ขาดยาว', ['absent', 'absent', 'absent'])]),
    }));
    const card = page.getByRole('region', { name: /^ขาดเรียนบ่อย/ });
    await expect(card.getByRole('listitem')).toHaveText(['ขาดยาวCE401 ขาด 3 คาบติดกัน', '66000003CE401 ขาด 2 คาบติดกัน', 'ขาดประปรายCE360 ขาด 3 ครั้ง']);
    await expect(card.getByRole('link').first()).toHaveAttribute('href', '/courses/c2/reports?studentCode=66000004');
  });

  test('the home page shows an exam to watch in another course, and the next class on a free day', async ({ context, page }) => {
    const duty = { id: 'e9', kind: 'exam', title: 'สอบกลางภาค', courseCode: 'CE999', courseName: 'วิชาของอาจารย์อื่น', roomName: '593', startsAt: time('09:00'), endsAt: time('12:00'), status: 'live', cameraOpen: true, hasCamera: false, hasDoorCamera: false, canDownload: false };
    const api: Record<string, unknown> = replies({ 'GET /courses/c1/sessions': [], 'GET /live/sessions': [duty], 'GET /sessions/e9/attendance': { ...class_({ id: 'e9', kind: 'exam' }), session: { ...view('e9', '09:00', '12:00', { kind: 'exam', courseId: null }), outOfRoomLimitMin: 10, recorded: true } } });
    await open(context, page, 'teacher', '/', api);
    const exam = page.getByRole('region', { name: 'วิชาของอาจารย์อื่น' });
    await expect(exam).toContainText('CE999, สอบกลางภาค, ห้อง 593, 09:00–12:00');
    // ห้องที่ไม่มีกล้องไม่มีปุ่มดูกล้อง และไม่ใช่วิชาของตัวเองจึงเปิดรายชื่อจากหน้ากล้อง
    await expect(exam.getByRole('link', { name: 'ดูกล้อง' })).toHaveCount(0);
    await expect(exam.getByRole('link', { name: 'เปิดรายชื่อ' })).toHaveAttribute('href', '/live/e9');

    api['GET /live/sessions'] = [];
    api['GET /courses/c1/sessions'] = [view('f1', '09:00', '12:00', { onDate: '2026-12-25', startsAt: at('2026-12-25', '09:00'), endsAt: at('2026-12-25', '12:00'), cancelled: true }), view('f2', '13:00', '15:00', { onDate: '2026-12-25', startsAt: at('2026-12-25', '13:00'), endsAt: at('2026-12-25', '15:00') })];
    await page.reload();
    const free = page.getByRole('region', { name: 'คาบวันนี้' });
    await expect(free).toContainText('วันนี้ไม่มีคาบ');
    await expect(free).toContainText('คาบถัดไป ศุกร์ 25 ธ.ค. 13:00, CE360 การออกแบบระบบฝังตัว');
  });

  test('a teacher without any course is led to add one', async ({ context, page }) => {
    await open(context, page, 'teacher', '/', replies({ 'GET /courses': [] }));
    await expect(page.getByText('ยังไม่มีวิชาที่สอน')).toBeVisible();
    await expect(page.getByRole('link', { name: 'เพิ่มวิชา' })).toHaveAttribute('href', '/courses');
    await expect(page.getByRole('region', { name: 'คาบวันนี้' })).toContainText('วันนี้ไม่มีคาบ');
  });

  test('a week that did not load for every course says so and can be tried again', async ({ context, page }) => {
    const second = { ...course, id: 'c2', code: 'CE401', name: 'เครือข่าย' };
    const api: Record<string, unknown> = replies({ 'GET /courses': [course, second], 'GET /courses/c2/sessions': fail(503, 'DATABASE_UNAVAILABLE', 'ฐานข้อมูลไม่ตอบ'), 'GET /courses/c2/schedules': [], 'GET /courses/c2/overrides': [] });
    await open(context, page, 'teacher', '/', api);
    const warning = page.getByText('โหลดตารางไม่ครบทุกวิชา');
    await expect(warning).toBeVisible();
    api['GET /courses/c2/sessions'] = [];
    await warning.getByRole('button', { name: 'ลองใหม่' }).click();
    await expect(warning).toHaveCount(0);
  });

  test('an unnamed trip can be given to a student or removed, and a refusal says why', async ({ context, page }) => {
    const lost = { id: 'u1', outAt: time('09:35'), imageUrl: null };
    const api: Record<string, unknown> = replies({ 'GET /sessions/s1/attendance': class_({}, { unknownTrips: [lost] }), 'POST /sessions/s1/trips/u1/review': fail(409, 'TRIP_OVERLAP', 'เวลาชนกับรอบอื่น') });
    const sent = await open(context, page, 'teacher', '/courses/c1/checkin/s1', api);
    const card = page.getByRole('region', { name: 'คนที่ไม่รู้จัก' });
    await expect(card).toContainText('ออกตอน 09:35');
    await expect(alertBox(card)).toHaveCount(0);
    await card.getByRole('button', { name: 'ระบุตัว' }).click();
    await choose(page, card.getByRole('combobox', { name: 'นักศึกษา' }), '66000002 บุญ มา');
    await card.getByRole('button', { name: 'บันทึก' }).click();
    await expect(alertBox(card)).toHaveText('เวลาชนกับรอบอื่น');
    await expect.poll(() => sent.at(-1)).toEqual(['POST /sessions/s1/trips/u1/review', { action: 'reassign', toCode: '66000002' }]);
    await card.getByRole('button', { name: 'ยกเลิก' }).click();
    api['POST /sessions/s1/trips/u1/review'] = class_({});
    await card.getByRole('button', { name: 'ลบรอบนี้' }).click();
    await dialog(page, 'ลบรอบนี้?').getByRole('button', { name: 'ลบรอบนี้' }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(() => sent.at(-1)).toEqual(['POST /sessions/s1/trips/u1/review', { action: 'reject' }]);
  });

  for (const [name, session, count] of [['running', {}, 1], ['later', { status: 'upcoming' }, 0], ['cancelled', { cancelled: true }, 0]] as const) {
    test(`the check-in page links to the camera only when there is one to watch: ${name}`, async ({ context, page }) => {
      await open(context, page, 'teacher', '/courses/c1/checkin/s1', replies({ 'GET /sessions/s1/attendance': class_(session) }));
      await expect(page.getByText('พฤหัสบดี 24 ธ.ค. 09:00–12:00, ห้อง 51106')).toBeVisible();
      await expect(page.locator('main a[href="/live/s1"]')).toHaveCount(count);
    });
  }

  test('a teacher works through the unsure faces one by one', async ({ context, page }) => {
    const spoof = row('66000007', 'หก ดี', 'pending', '09:07', { reviewReason: 'spoof' });
    const unsure = { id: 't9', guessCode: '66000005', guessName: 'เอก ชัย', score: null, outAt: time('09:40'), brief: true, imageUrl: null };
    const start = class_({}, { rows: [...rows, spoof], tripReviews: [unsure] });
    const api: Record<string, unknown> = replies({ 'GET /sessions/s1/attendance': start });
    const sent = await open(context, page, 'teacher', '/', api);
    const card = review(page);
    await expect(card).toContainText('เจน รัก');
    await expect(card).toContainText('62% เหมือน');
    await expect(card).toContainText('เข้า 09:05');
    await expect(card.getByText('อาจเป็นรูปหรือจอ')).toHaveCount(0);

    // รูปหลอก ไม่มีคะแนน
    await card.getByRole('button', { name: 'ข้าม' }).click();
    await expect(card).toContainText('หก ดี');
    await expect(card).not.toContainText('เหมือน');
    await expect(card.getByText('อาจเป็นรูปหรือจอ')).toBeVisible();
    await card.getByRole('button', { name: 'ไม่นับรูปนี้' }).click();
    await dialog(page, 'ไม่นับรูปนี้?').getByRole('button', { name: 'ยกเลิก' }).click();
    expect(sent).toEqual([]);

    // เปลี่ยนคน เลือกได้เฉพาะคนที่ยังไม่มีสถานะ
    await card.getByRole('button', { name: 'เปลี่ยนคน' }).click();
    await expect(card.getByRole('button', { name: 'บันทึก' })).toBeDisabled();
    await expect(card.getByRole('combobox', { name: 'นักศึกษา' }).locator('option')).toHaveText(['เลือกนักศึกษา', '66000004']);
    await choose(page, card.getByRole('combobox', { name: 'นักศึกษา' }), '66000004');
    api['POST /sessions/s1/attendance/66000007/review'] = class_({}, { tripReviews: [unsure] });
    await card.getByRole('button', { name: 'บันทึก' }).click();
    await expect.poll(() => sent.at(-1)).toEqual(['POST /sessions/s1/attendance/66000007/review', { action: 'reassign', toCode: '66000004' }]);

    // รอบออกนอกห้อง ใส่เวลากลับได้ บันทึกไม่ได้ให้บอกเหตุผล
    await expect(card).toContainText('ออก 09:40');
    await expect(card).toContainText('กลับภายใน 10 วินาที');
    await card.getByRole('button', { name: 'เปลี่ยนคน' }).click();
    await choose(page, card.getByRole('combobox', { name: 'นักศึกษา' }), '66000001 นางสาวกานต์ ดี');
    await card.getByRole('button', { name: 'เวลากลับ เลือกเวลา' }).click();
    await page.keyboard.type('0955');
    await page.keyboard.press('Enter');
    api['POST /sessions/s1/trips/t9/review'] = fail(409, 'TRIP_OVERLAP', 'เวลาชนกับรอบอื่น');
    await card.getByRole('button', { name: 'บันทึก' }).click();
    await expect(alertBox(card)).toHaveText('เวลาชนกับรอบอื่น');
    await expect.poll(() => sent.at(-1)).toEqual(['POST /sessions/s1/trips/t9/review', { action: 'reassign', toCode: '66000001', backAt: '2026-12-24T02:55:00.000Z' }]);
    api['POST /sessions/s1/trips/t9/review'] = class_({});
    await card.getByRole('button', { name: 'ไม่ใช่ ลบรอบนี้' }).click();
    await dialog(page, 'ลบรอบนี้?').getByRole('button', { name: 'ลบรอบนี้' }).click();
    await expect(card).toContainText('เจน รัก');
    await expect.poll(() => sent.at(-1)).toEqual(['POST /sessions/s1/trips/t9/review', { action: 'reject' }]);
    await expect(card.getByRole('button', { name: 'ข้าม' })).toHaveCount(0);

    api['POST /sessions/s1/attendance/66000003/review'] = class_({}, { rows: rows.map((item) => (item.status === 'pending' ? { ...item, status: 'present' } : item)) });
    await card.getByRole('button', { name: 'ใช่', exact: true }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(() => sent.at(-1)).toEqual(['POST /sessions/s1/attendance/66000003/review', { action: 'confirm' }]);
  });

  test('a trip out of the room can be corrected or deleted from the class list', async ({ context, page }) => {
    const api: Record<string, unknown> = replies({ 'GET /sessions/s1/attendance': class_({}, { unknownTrips: [{ id: 'u1', outAt: time('09:15'), imageUrl: null }] }) });
    const sent = await open(context, page, 'teacher', '/courses/c1/checkin/s1', api);
    const attention = page.getByRole('table', { name: 'ต้องตรวจสอบ' }).locator('tbody tr');
    // คนที่ยังไม่มีชื่อเรียงด้วยกันได้ ไม่หายจากรายการ
    await expect(attention).toHaveText([/66000003.*รอตรวจ/, /ยังไม่มีชื่อ66000004/, /66000005.*ออกไป 10 นาที/]);
    await page.getByRole('searchbox', { name: 'ค้นชื่อหรือรหัส' }).fill('66000004');
    await expect(page.getByRole('table', { name: 'รายชื่อ' }).locator('tbody tr')).toHaveCount(1);
    await page.getByRole('searchbox', { name: 'ค้นชื่อหรือรหัส' }).fill('กานต์');
    await expect(page.getByRole('table', { name: 'รายชื่อ' }).locator('tbody tr')).toHaveText([/66000001/]);
    await page.getByRole('searchbox', { name: 'ค้นชื่อหรือรหัส' }).fill('');

    await attention.nth(2).getByRole('button').first().click();
    const box = dialog(page, 'เอก ชัย');
    await expect(box).toContainText('09:50');
    await expect(box.getByRole('button', { name: 'บันทึก' })).toBeDisabled();
    api['DELETE /sessions/s1/trips/x1'] = fail(500, 'BROKEN', 'ลบไม่ได้ ลองใหม่');
    await box.getByRole('button', { name: 'ลบรอบนี้' }).click();
    await dialog(page, 'ลบรอบนี้?').getByRole('button', { name: 'ลบรอบนี้' }).click();
    await expect(alertBox(box)).toHaveText('ลบไม่ได้ ลองใหม่');
    api['DELETE /sessions/s1/trips/x1'] = class_({}, { rows: rows.map((item) => ({ ...item, outOfRoom: none })) });
    await box.getByRole('button', { name: 'ลบรอบนี้' }).click();
    await dialog(page, 'ลบรอบนี้?').getByRole('button', { name: 'ลบรอบนี้' }).click();
    await expect(box).toBeHidden();
    await expect(attention).toHaveCount(2);
    await expect.poll(() => sent.map(([name]) => name)).toEqual(['DELETE /sessions/s1/trips/x1', 'DELETE /sessions/s1/trips/x1']);
  });

  test('checking in for an exam marks who lost the right to sit it, a normal class does not ask', async ({ context, page }) => {
    let asked = 0;
    const sitting = view('e1', '09:00', '12:00', { kind: 'exam', title: 'สอบกลางภาค' });
    const api: Record<string, unknown> = replies({
      'GET /courses/c1/sessions': [view('s1', '07:00', '08:00'), sitting],
      'GET /sessions/s1/attendance': class_({}),
      'GET /sessions/e1/attendance': class_(sitting, { rows: rows.slice(0, 2) }),
    });
    api['GET /courses/c1/reports/exam-rights'] = (route: Route) => {
      asked += 1;
      return json(route, { max: 3, exams: [{ sessionId: 'other', students: [{ studentCode: '66000002', fullName: null, count: 9 }] }, { sessionId: 'e1', students: [{ studentCode: '66000001', fullName: null, count: 4 }] }] });
    };
    await open(context, page, 'teacher', '/courses/c1/checkin/e1', api);
    const one = (code: string) => page.getByRole('row').filter({ hasText: code });
    await expect(one('66000001')).toContainText('หมดสิทธิ์สอบ ขาดและลา 4 ครั้ง');
    await expect(one('66000002')).not.toContainText('หมดสิทธิ์สอบ');
    // หน้านี้ดึงผลใหม่ทุก 5 วินาที แต่รายชื่อหมดสิทธิ์ถามครั้งเดียว
    await page.clock.runFor(30_000);
    expect(asked).toBe(1);

    await page.goto('/courses/c1/checkin/s1');
    await expect(page.locator('main')).toContainText('รายชื่อ');
    await page.clock.runFor(10_000);
    expect(asked).toBe(1);
  });

  test('the class picker goes back past a holiday and says when there is nothing older', async ({ context, page }) => {
    const old = view('old', '09:00', '12:00', { onDate: '2026-10-29', startsAt: at('2026-10-29', '09:00'), endsAt: at('2026-10-29', '12:00'), status: 'ended' });
    const asked: string[] = [];
    const api: Record<string, unknown> = replies({ 'GET /sessions/old/attendance': class_(old) });
    api['GET /courses/c1/sessions'] = (route: Route) => {
      const url = new URL(route.request().url()).searchParams;
      asked.push(`${url.get('from')} ${url.get('to')}`);
      const inside = [old, view('s1', '09:00', '12:00'), view('s2', '13:00', '15:00', { kind: 'exam', title: null, status: 'upcoming' })].filter((item) => item.onDate >= url.get('from')! && item.onDate <= url.get('to')!);
      return json(route, inside);
    };
    await open(context, page, 'teacher', '/courses/c1/checkin', api);
    await expect(page).toHaveURL(/checkin\/s1$/);
    const picker = page.getByRole('combobox', { name: 'เลือกคาบ' });
    await expect(picker.locator('option')).toHaveText(['พฤหัสบดี 24 ธ.ค. 13:00, สอบ, วันนี้', 'พฤหัสบดี 24 ธ.ค. 09:00, วันนี้']);
    await expect(page.getByRole('button', { name: 'คาบถัดไป' })).toBeEnabled();
    await page.getByRole('button', { name: 'คาบก่อนหน้า' }).click();
    await expect(page).toHaveURL(/checkin\/old$/);
    // ถามทีละเดือน เดือนที่ไม่มีคาบข้ามไปเอง
    expect([...new Set(asked)]).toEqual(['2026-11-30 2026-12-30', '2026-10-30 2026-11-29', '2026-09-29 2026-10-29']);
    await page.getByRole('button', { name: 'คาบก่อนหน้า' }).click();
    await expect(page.getByText('ไม่มีคาบก่อนหน้านี้')).toBeVisible();
    await expect(page.getByRole('button', { name: 'คาบก่อนหน้า' })).toBeDisabled();
    await expect(page).toHaveURL(/checkin\/old$/);
  });
});

test.describe('form controls', () => {
  const many = Array.from({ length: 14 }, (_, index) => ({ id: `r${index}`, name: `${index < 9 ? 'A' : 'B'}${index + 1}` }));
  const examForm = async (context: Parameters<typeof open>[0], page: Page, list: object[] = many) => {
    await open(context, page, 'teacher', '/courses/c1/exams', { 'GET /courses/c1': course, 'GET /rooms': list, 'GET /teachers': teachers, 'GET /courses/c1/rules': courseRules, 'GET /courses/c1/exams': [] });
    await page.getByRole('button', { name: 'เพิ่มคาบสอบ' }).click();
    return dialog(page, 'เพิ่มคาบสอบ');
  };

  test('a list can be used with the keyboard and searched when it is long', async ({ context, page }) => {
    const form = await examForm(context, page);
    const room = select(form, 'ห้อง');
    const cursor = page.locator('.cp-options [data-cursor=true]');
    const list = page.locator('.cp-options');
    await expect(room).toHaveValue('r0');
    await room.focus();
    await page.keyboard.press('ArrowDown');
    await expect(cursor).toHaveText('A1');
    for (const [key, text] of [['ArrowDown', 'A2'], ['PageDown', 'A9'], ['PageDown', 'B14'], ['ArrowDown', 'B14'], ['ArrowUp', 'B13'], ['PageUp', 'A6'], ['PageUp', 'A1'], ['ArrowUp', 'A1']]) {
      await page.keyboard.press(key);
      await expect(cursor).toHaveText(text);
    }
    // ช่องค้นหารับแป้นพิมพ์ทันที แป้น Esc ปิดแค่รายการ ไม่ปิดฟอร์ม
    await page.keyboard.type('b1');
    await expect(list.getByRole('option')).toHaveText(['B10', 'B11', 'B12', 'B13', 'B14']);
    await expect(cursor).toHaveText('B10');
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    await expect(form).toBeVisible();
    await expect(room).toBeFocused();
    await expect(room).toHaveValue('r0');
    await page.keyboard.press('Enter');
    await page.keyboard.type('zz');
    await expect(page.getByText('ไม่พบ', { exact: true })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(room).toHaveValue('r0');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Enter');
    await page.keyboard.type('b12');
    await page.keyboard.press('Enter');
    await expect(room).toHaveValue('r11');
    await expect(list).toHaveCount(0);
    // เปิดอีกครั้ง เครื่องหมายถูกอยู่ที่ห้องที่เลือก กดข้างนอกแล้วปิด
    await room.locator('..').locator('button').click();
    await expect(list.getByRole('option', { selected: true })).toHaveText('B12');
    await form.getByRole('heading').first().click();
    await expect(list).toHaveCount(0);
  });

  test('a short list jumps to the item whose first letters are typed', async ({ context, page }) => {
    const form = await examForm(context, page, ['A1', 'A2', 'B1', 'C1'].map((name) => ({ id: name, name })));
    const room = select(form, 'ห้อง');
    const cursor = page.locator('.cp-options [data-cursor=true]');
    await room.focus();
    await page.keyboard.press(' ');
    // ช่องค้นหามีเฉพาะรายการยาว
    await expect(page.getByRole('searchbox', { name: 'ค้นหาในรายการ' })).toHaveCount(0);
    await page.keyboard.type('c');
    await expect(cursor).toHaveText('C1');
    // เว้นไปแล้วพิมพ์ใหม่ นับเป็นคำใหม่
    await page.waitForTimeout(700);
    await page.keyboard.type('a2');
    await expect(cursor).toHaveText('A2');
    await page.keyboard.press('End');
    await expect(cursor).toHaveText('C1');
    await page.keyboard.press('Home');
    await expect(cursor).toHaveText('A1');
    // Tab ปิดรายการแล้วไปช่องถัดไป ไม่เปลี่ยนค่า
    await page.keyboard.press('End');
    await page.keyboard.press('Tab');
    await expect(page.locator('.cp-options')).toHaveCount(0);
    await expect(room).not.toBeFocused();
    await expect(room).toHaveValue('A1');
    await room.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('End');
    await page.keyboard.press(' ');
    await expect(room).toHaveValue('C1');
  });

  test('a day can be picked with the keyboard, by month and by year', async ({ context, page }) => {
    const form = await examForm(context, page);
    const day = form.getByRole('button', { name: /^วันที่/ });
    const cursor = page.locator('.cp-calendar [data-cursor=true]');
    const title = page.locator('.cp-calendar-title');
    await day.focus();
    await page.keyboard.press('Enter');
    await expect(title).toHaveText('ธันวาคม 2569');
    for (const [key, label] of [['ArrowRight', '1 ม.ค. 2570'], ['ArrowDown', '8 ม.ค. 2570'], ['ArrowLeft', '7 ม.ค. 2570'], ['PageDown', '7 ก.พ. 2570'], ['Shift+PageUp', '7 ก.พ. 2569'], ['ArrowUp', '31 ม.ค. 2569'], ['PageUp', '28 ธ.ค. 2568']]) {
      await page.keyboard.press(key);
      await expect(cursor).toHaveAttribute('aria-label', label);
    }
    await page.keyboard.press('Escape');
    await expect(title).toHaveCount(0);
    await expect(day).toBeFocused();
    await expect(day).toHaveAccessibleName(/31 ธ\.ค\. 2569/);

    // กดชื่อเดือนแล้วเลือกเดือน กดปีแล้วเลือกปี
    await page.keyboard.press('Enter');
    await title.click();
    await expect(title).toHaveText('2569');
    await expect(page.getByRole('button', { name: 'ธันวาคม', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'ปีถัดไป' }).click();
    await expect(title).toHaveText('2570');
    await title.click();
    await expect(title).toHaveText('2559 - 2570');
    await expect(title).toBeDisabled();
    await expect(page.locator('.cp-calendar .months button')).toHaveText(Array.from({ length: 12 }, (_, index) => String(2559 + index)));
    await page.getByRole('button', { name: 'ช่วงปีถัดไป' }).click();
    await expect(title).toHaveText('2571 - 2582');
    await page.getByRole('button', { name: 'ช่วงปีก่อน' }).click();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.cp-calendar [aria-pressed=true]')).toHaveText('2569');
    await page.keyboard.press('Enter');
    await expect(title).toHaveText('2569');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.cp-calendar [aria-pressed=true]')).toHaveText('กันยายน');
    await page.keyboard.press('Enter');
    await expect(title).toHaveText('กันยายน 2569');
    // วันที่ 31 ไม่มีในเดือนกันยายน ใช้วันที่ 28 แทน
    await expect(cursor).toHaveAttribute('aria-label', '28 ก.ย. 2569');
    await page.keyboard.press('Enter');
    await expect(day).toHaveAccessibleName(/28 ก\.ย\. 2569/);
    // ช่องที่ต้องกรอกไม่มีปุ่มล้าง แต่กลับมาวันนี้ได้
    await day.click();
    await expect(page.getByRole('button', { name: 'ล้าง' })).toHaveCount(0);
    await page.getByRole('button', { name: 'วันนี้', exact: true }).click();
    await expect(day).toHaveAccessibleName(/24 ธ\.ค\. 2569/);
  });

  test('a time can be typed, stepped with the arrows or clicked', async ({ context, page }) => {
    const form = await examForm(context, page);
    const start = form.getByRole('button', { name: /^เริ่ม/ });
    await start.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.type('2359');
    await expect(start).toHaveAccessibleName('เริ่ม 23:59');
    for (const [key, time] of [['ArrowDown', '23:00'], ['ArrowRight', '00:00'], ['ArrowUp', '00:59'], ['ArrowLeft', '23:59']]) {
      await page.keyboard.press(key);
      await expect(start).toHaveAccessibleName(`เริ่ม ${time}`);
    }
    // 2570 ไม่ใช่เวลา ไม่เปลี่ยนค่า
    await page.keyboard.type('2570');
    await expect(start).toHaveAccessibleName('เริ่ม 23:59');
    await page.keyboard.press('Escape');
    await expect(page.locator('.cp-times')).toHaveCount(0);
    await expect(form).toBeVisible();
    await expect(start).toBeFocused();
    await start.click();
    await page.getByRole('listbox', { name: 'ชั่วโมง' }).getByRole('option', { name: '08', exact: true }).click();
    await expect(page.locator('.cp-times')).toBeVisible();
    await page.getByRole('listbox', { name: 'นาที' }).getByRole('option', { name: '05', exact: true }).click();
    await expect(start).toHaveAccessibleName('เริ่ม 08:05');
    await expect(page.locator('.cp-times')).toHaveCount(0);
  });

  test('the number buttons stop at the lowest and highest value', async ({ context, page }) => {
    const form = await examForm(context, page);
    const late = form.getByLabel('สายหลัง (นาที)');
    const box = late.locator('..');
    await late.fill('1');
    await box.getByRole('button', { name: 'ลด' }).click();
    await box.getByRole('button', { name: 'ลด' }).click();
    await expect(late).toHaveValue('0');
    await late.fill('239');
    await box.getByRole('button', { name: 'เพิ่ม' }).click();
    await box.getByRole('button', { name: 'เพิ่ม' }).click();
    await expect(late).toHaveValue('240');
  });
});

test.describe('press and focus', () => {
  const api = { 'GET /courses/c1': course, 'GET /rooms': rooms, 'GET /teachers': teachers, 'GET /courses/c1/rules': courseRules, 'GET /courses/c1/exams': [] };
  const scale = (button: Locator) => button.evaluate((element) => getComputedStyle(element).scale);
  // กดค้างไว้ที่กลางปุ่ม
  async function hold(page: Page, button: Locator) {
    // ระหว่างโหลดมีปุ่มชื่อเดียวกันที่ยังกดไม่ได้อยู่ก่อน
    await expect(button).toBeEnabled();
    const box = (await button.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
  }

  test('buttons sink a little while held, unless motion is reduced', async ({ context, page }) => {
    await open(context, page, 'teacher', '/courses/c1/exams', api);
    const button = page.getByRole('button', { name: 'เพิ่มคาบสอบ' });
    await hold(page, button);
    await expect.poll(() => scale(button)).toBe('0.98');
    await page.mouse.up();
    // ขอบปุ่มหดไปนิดเดียว กดแล้วต้องได้ผลตามเดิม
    const form = dialog(page, 'เพิ่มคาบสอบ');
    await expect(form).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(form).toBeHidden();
    await expect.poll(() => scale(button)).toBe('none');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await hold(page, button);
    expect(await scale(button)).toBe('none');
    await page.mouse.up();
  });

  test('a field shows its focus ring at once', async ({ context, page }) => {
    await open(context, page, 'teacher', '/courses/c1/exams', api);
    await page.getByRole('button', { name: 'เพิ่มคาบสอบ' }).click();
    const form = dialog(page, 'เพิ่มคาบสอบ');
    for (const field of [form.getByLabel('ชื่อการสอบ'), form.getByRole('button', { name: /^วันที่/ })]) {
      await form.getByLabel('สายหลัง (นาที)').focus();
      await page.waitForTimeout(300);
      const read = () => field.evaluate((element) => { const { boxShadow, borderColor } = getComputedStyle(element); return { boxShadow, borderColor }; });
      const before = await read();
      const first = await field.evaluate((element) => { (element as HTMLElement).focus({ focusVisible: true } as FocusOptions); const { boxShadow, borderColor } = getComputedStyle(element); return { boxShadow, borderColor }; });
      expect(first).not.toEqual(before);
      await page.waitForTimeout(300);
      expect(first).toEqual(await read());
    }
  });
});

test.describe('overview and history', () => {
  const counts = (present: number, late: number, absent: number, leave = 0, pending = 0) => ({ present, late, absent, leave, pending, total: present + late + absent + leave + pending });
  const session = (id: string, onDate: string, start: string, result: object) => ({ sessionId: id, onDate, startsAt: at(onDate, start), endsAt: at(onDate, '20:00'), kind: 'class', title: null, roomName: '51106', counts: result });
  const user = (id: string, role: string, change: object = {}) => ({ id, role, fullName: id, email: `${id}@example.test`, studentId: null, hasFace: false, ...change });
  const slot = (roomId: string, roomName: string, startTime: string, endTime: string) => ({ id: `${roomId}${startTime}`, courseId: 'c1', weekday: 1, startTime, endTime, roomId, roomName, courseCode: 'CE360' });
  const seen = (change: object = {}) => ({ viewedAt: at('2026-12-23', '10:00'), until: at('2026-12-23', '10:25'), kind: 'live', viewerName: 'อ. สอง', viewerEmail: 'two@example.test', courseCode: 'CE360', courseName: 'ฝังตัว', roomName: '51106', startsAt: at('2026-12-23', '09:00'), endsAt: at('2026-12-23', '12:00'), sessionKind: 'class', sessionTitle: null, isTeacherOfCourse: true, ...change });

  test('overview charts finish within half a second and show their numbers from the start', async ({ context, page }) => {
    await page.addInitScript(() => {
      const started: { target: string; end: number }[] = [];
      Object.assign(window, { started });
      document.addEventListener('animationstart', ({ target }) => {
        const element = target as Element;
        if (!element.closest('.cp-chart')) return;
        for (const animation of element.getAnimations()) started.push({ target: element.getAttribute('class')!, end: Number(animation.effect!.getComputedTiming().endTime) });
      }, true);
    });
    const report = { course, summary: { totalSessions: 2, totalStudents: 10, counts: counts(0, 0, 0), attendanceRate: 0 }, students: [],
      sessions: [session('a', '2026-12-14', '09:00', counts(6, 2, 2)), session('b', '2026-12-21', '09:00', counts(9, 0, 1))] };
    await open(context, page, 'admin', '/admin', {
      'GET /admin/users': [user('t1', 'teacher'), user('s1', 'student', { studentId: '69000001', hasFace: true })],
      'GET /courses': [course], 'GET /admin/rooms': rooms, 'GET /admin/cameras': [], 'GET /live/sessions': [], 'GET /admin/video-views': [],
      'GET /courses/c1/reports/attendance': report, 'GET /courses/c1/schedules': [slot('r1', '51106', '09:00', '12:00'), slot('r2', '593', '13:00', '14:30')],
    });
    // กราฟวาดเมื่ออยู่ในจอ ต้องรอเส้นขึ้นก่อนค่อยเลื่อนลง ไม่งั้นเครื่องช้าจะเลื่อนผ่านไปก่อน
    const line = page.getByRole('region', { name: 'อัตราเข้าเรียนรายสัปดาห์' });
    await line.scrollIntoViewIfNeeded();
    await expect(line.locator('.cp-draw')).toBeVisible();
    const used = page.getByRole('region', { name: 'ชั่วโมงใช้ห้องต่อสัปดาห์' });
    await used.scrollIntoViewIfNeeded();
    await page.getByRole('region', { name: 'ลงทะเบียนใบหน้าตามชั้นปี' }).scrollIntoViewIfNeeded();
    const started = () => page.evaluate(() => (window as unknown as { started: { target: string; end: number }[] }).started);
    await expect.poll(async () => new Set((await started()).map(({ target }) => target.includes('cp-draw') ? 'line' : 'bar')).size).toBe(2);
    for (const { target, end } of await started()) expect(end, target).toBeLessThanOrEqual(500);
    // ตัวเลขบนเส้นต้องไม่อยู่ในรูปที่กำลังวาด และตัวเลขท้ายแท่งไม่เลื่อนตามแท่ง
    await expect(line.getByText('90.0%', { exact: true })).toBeVisible();
    await expect(line.locator('.cp-draw').getByText('90.0%', { exact: true })).toHaveCount(0);
    const spots = await used.locator('.cp-bar').first().evaluate((bar) => {
      const number = bar.nextElementSibling!;
      const chart = bar.closest<HTMLElement>('.cp-chart')!;
      const read = () => ({ x: number.getBoundingClientRect().x, visibility: getComputedStyle(number).visibility });
      const settled = read();
      chart.dataset.shown = 'false';
      const waiting = read();
      chart.dataset.shown = 'true';
      return { settled, waiting, drawing: read() };
    });
    expect(spots.waiting).toEqual(spots.settled);
    expect(spots.drawing).toEqual(spots.settled);
  });

  test('the overview adds up every course and lists what needs care', async ({ context, page }) => {
    const second = { id: 'c2', code: 'CE401', name: 'เครือข่าย', section: null, teacherId: 'gone' };
    const report = (of: object, sessions: object[], students: object[] = []) => ({ course: of, summary: { totalSessions: sessions.length, totalStudents: 10, counts: counts(0, 0, 0), attendanceRate: 0 }, sessions, students });
    const api: Record<string, unknown> = {
      'GET /admin/users': [user('t1', 'teacher'), user('s1', 'student', { studentId: '69000001', hasFace: true }), user('s2', 'student', { studentId: '69000002' }), user('s3', 'student')],
      'GET /courses': [course, second], 'GET /admin/rooms': [...rooms, { id: 'r3', name: '700' }],
      'GET /admin/cameras': [{ id: 'a', roomId: 'r1', roomName: '51106', kind: 'front', lastSeenAt: null, hasToken: true }],
      'GET /live/sessions': [{ id: 'l1', kind: 'class', title: null, courseCode: 'CE360', courseName: 'ฝังตัว', roomName: '51106', startsAt: at('2026-12-24', '13:00'), endsAt: at('2026-12-24', '15:00'), status: 'upcoming', cameraOpen: false, hasCamera: true, hasDoorCamera: false, canDownload: false }],
      'GET /admin/video-views': [seen({ isTeacherOfCourse: false }), seen()],
      'GET /courses/c1/reports/attendance': report(course, [session('a', '2026-12-14', '09:00', counts(6, 2, 2)), session('b', '2026-12-21', '18:00', counts(9, 0, 1)), session('c', '2026-11-09', '13:00', counts(0, 0, 10))], [
        { studentCode: '69000002', fullName: 'บุญ มา', userId: null, counts: counts(0, 0, 3), totalSessions: 3, attendanceRate: 0, outOfRoomSeconds: 0, sessions: [{ sessionId: 'b', onDate: '2026-12-21', startsAt: at('2026-12-21', '18:00'), status: 'absent' }, { sessionId: 'a', onDate: '2026-12-14', startsAt: at('2026-12-14', '09:00'), status: 'absent' }] },
      ]),
      'GET /courses/c2/reports/attendance': report(second, [session('d', '2026-12-20', '13:00', counts(10, 0, 0))]),
      'GET /courses/c1/schedules': [slot('r1', '51106', '09:00', '12:00'), slot('r2', '593', '13:00', '14:30')], 'GET /courses/c2/schedules': [slot('r2', '593', '09:00', '10:00')],
    };
    await open(context, page, 'admin', '/admin', api);
    const part = (name: string | RegExp) => page.getByRole('region', { name });
    await expect(part('ต้องดูแล').getByRole('listitem')).toHaveText([
      /^กล้องห้อง 51106 ไม่ติดต่อ 1 ตัวมีเรียน CE360 วันนี้ 13:00$/, /^ยังไม่มีอาจารย์ผู้สอน 1 วิชา/, /^ยังไม่ลงทะเบียนใบหน้า 2 คน/, /^ดูกล้องวิชาที่ไม่ได้สอน 1 ครั้งล่าสุด อ\. สอง, CE360$/,
    ]);
    // 27 จาก 40 คน-คาบ
    await expect(part('ตัวเลขรวม')).toContainText('อัตราเข้าเรียน67.5%');
    await expect(part('ตัวเลขรวม')).toContainText('ลงทะเบียนใบหน้า1 / 3เหลือ 2 คน');
    await expect(part('ผลเช็กชื่อ').locator('dl > div')).toHaveText([/^มา25 ครั้ง62\.5%$/, /^สาย2 ครั้ง5\.0%$/, /^ขาด13 ครั้ง32\.5%$/, /^ลา0 ครั้ง0\.0%$/, /^รอตรวจ0 ครั้ง0\.0%$/]);
    // จันทร์ถึงศุกร์มีทุกวัน เสาร์อาทิตย์มีเฉพาะเมื่อมีคาบ
    const slots = part('อัตราเข้าเรียนตามวันและเวลา').locator('tbody tr');
    await expect(slots).toHaveText([/^จันทร์80\.0%0\.0%90\.0%$/, /^อังคาร---$/, /^พุธ---$/, /^พฤหัสบดี---$/, /^ศุกร์---$/, /^อาทิตย์-100\.0%-$/]);
    const table = part('รายวิชา').locator('tbody tr');
    await expect(table).toHaveText([/CE360.*t1.*56\.7%10315213/, /CE401.*ไม่พบบัญชีผู้สอน.*100\.0%/]);
    await part('รายวิชา').getByRole('button', { name: 'เข้าเรียน' }).click();
    await expect(table.first()).toContainText('CE401');
    await part('รายวิชา').getByRole('button', { name: 'ขาด' }).click();
    await expect(table.first()).toContainText('CE360');
    await part('รายวิชา').getByRole('button', { name: 'วิชา', exact: true }).click();
    await expect(part('รายวิชา').getByRole('columnheader', { name: 'วิชา', exact: true })).toHaveAttribute('aria-sort', 'ascending');
    await expect(table.first()).toContainText('CE360');
    await expect(part('ชั่วโมงใช้ห้องต่อสัปดาห์').getByRole('listitem')).toHaveText(['511063', '5932.5']);
    await expect(part('ชั่วโมงใช้ห้องต่อสัปดาห์')).toContainText('อีก 1 ห้องยังไม่มีคาบ');
    await expect(part(/^ขาดเรียนบ่อย/).getByRole('listitem')).toHaveText(['บุญ มาCE360 ขาด 3 ครั้ง ติดกัน 2 คาบล่าสุด']);
    await expect(part('ลงทะเบียนใบหน้าตามชั้นปี').getByRole('listitem')).toHaveText(['ชั้นปีที่ 11 / 2', 'ไม่ระบุ0 / 1']);
    await part('อัตราเข้าเรียนรายสัปดาห์').getByRole('button', { name: 'ดูตาราง' }).click();
    await expect(part('อัตราเข้าเรียนรายสัปดาห์').locator('tbody tr').last()).toContainText('90.0%');

    // 4 สัปดาห์ล่าสุดไม่รวมคาบเดือนพฤศจิกายน แล้วเลือกดูวิชาเดียว
    await page.getByRole('button', { name: '4 สัปดาห์ล่าสุด' }).or(page.getByRole('tab', { name: '4 สัปดาห์ล่าสุด' })).click();
    await expect(part('ตัวเลขรวม')).toContainText('อัตราเข้าเรียน90.0%');
    await choose(page, page.getByRole('combobox', { name: 'วิชา' }), 'CE401');
    await expect(table).toHaveCount(1);
    const file = page.waitForEvent('download');
    await page.getByRole('button', { name: 'ส่งออก CSV' }).click();
    expect((await file).suggestedFilename()).toBe('classping-overview-2026-12-24.csv');
  });

  test('the overview says which numbers are missing instead of showing wrong ones', async ({ context, page }) => {
    const second = { ...course, id: 'c2', code: 'CE401' };
    await open(context, page, 'admin', '/admin', {
      'GET /admin/users': [user('t1', 'teacher')], 'GET /courses': [course, second], 'GET /admin/rooms': rooms, 'GET /admin/cameras': fail(500, 'BROKEN', 'พัง'), 'GET /live/sessions': fail(500, 'BROKEN', 'พัง'), 'GET /admin/video-views': [],
      'GET /courses/c1/reports/attendance': fail(500, 'BROKEN', 'พัง'), 'GET /courses/c2/reports/attendance': { course: second, summary: { totalSessions: 0, totalStudents: 0, counts: counts(0, 0, 0), attendanceRate: 0 }, sessions: [], students: [] },
      'GET /courses/c1/schedules': fail(500, 'BROKEN', 'พัง'), 'GET /courses/c2/schedules': [],
    });
    await expect(page.getByText('โหลดรายงานไม่ได้ 1 วิชา ตัวเลขนี้ยังไม่ครบ')).toBeVisible();
    await expect(page.getByText('โหลดตารางไม่ได้ 1 วิชา ตัวเลขนี้ยังไม่ครบ')).toBeVisible();
    await expect(page.getByText('โหลดคาบวันนี้ไม่ได้')).toBeVisible();
    await expect(page.getByText('ไม่มีเรื่องค้าง')).toBeVisible();
    await expect(page.getByRole('button', { name: 'ส่งออก CSV' })).toBeDisabled();
    await expect(page.getByText('ยังไม่มีผลเช็กชื่อในช่วงนี้')).toHaveCount(4);
    await expect(page.getByText('อีก 1 วิชายังไม่มีผลเช็กชื่อ')).toBeVisible();
  });

  test('the camera history shows who watched, for how long and in which class', async ({ context, page }) => {
    const asked: string[] = [];
    let list: object[] = [seen({ isTeacherOfCourse: false }), seen({ kind: 'download', until: at('2026-12-23', '10:00'), viewerName: null, sessionKind: 'exam', sessionTitle: 'สอบกลางภาค' })];
    const api: Record<string, unknown> = { 'GET /admin/video-views': (route: Route) => { asked.push(new URL(route.request().url()).search); return json(route, list); } };
    await open(context, page, 'admin', '/admin/video-views', api);
    const table = page.getByRole('region', { name: 'รายการดูกล้อง' }).locator('tbody tr');
    await expect(table).toHaveText([
      /^พุธ 23 ธ\.ค\. 10:00–10:25อ\. สองtwo@example\.testไม่ใช่ผู้สอนวิชานี้ดูสดCE360 ฝังตัวพุธ 23 ธ\.ค\. 09:00, 51106$/,
      /^พุธ 23 ธ\.ค\. 10:00two@example\.testดาวน์โหลดCE360 ฝังตัวพุธ 23 ธ\.ค\. 09:00, 51106, สอบกลางภาค$/,
    ]);
    await expect.poll(() => asked[0]).toBe('?from=2026-12-18&to=2026-12-24');
    list = [];
    await page.getByRole('button', { name: /^ตั้งแต่/ }).click();
    // เลือกเกินวันสิ้นสุดไม่ได้
    await expect(page.getByRole('button', { name: '25 ธ.ค. 2569' })).toBeDisabled();
    await page.getByRole('button', { name: '1 ธ.ค. 2569', exact: true }).click();
    await expect(page.getByText('ไม่มีใครดูกล้องในช่วงนี้')).toBeVisible();
    await expect.poll(() => asked.at(-1)).toBe('?from=2026-12-01&to=2026-12-24');
    api['GET /admin/video-views'] = fail(500, 'BROKEN', 'โหลดไม่ได้');
    await page.getByRole('button', { name: /^ถึง/ }).click();
    await page.getByRole('button', { name: '3 ธ.ค. 2569', exact: true }).click();
    await expect(alertBox(page)).toHaveText('โหลดไม่ได้');
  });

  test('the course list tells when each course meets next', async ({ context, page }) => {
    const next = (id: string, day: string, start: string, end: string, change: object = {}) => ({ id, kind: 'class', title: null, scheduleId: null, courseId: 'c1', roomId: 'r1', roomName: '51106', onDate: day, startsAt: at(day, start), endsAt: at(day, end), status: 'upcoming', cancelled: false, ...change });
    const others = [{ ...course, id: 'c2', code: 'CE401', section: null }, { ...course, id: 'c3', code: 'CE402', section: null }, { ...course, id: 'c4', code: 'CE403', section: null }];
    await open(context, page, 'teacher', '/courses', {
      'GET /courses': [course, ...others], 'GET /courses/c1/sessions': [next('b', '2026-12-26', '13:00', '16:00'), next('x', '2026-12-24', '11:00', '12:00', { cancelled: true }), next('old', '2026-12-24', '07:00', '09:00'), next('a', '2026-12-24', '13:00', '16:00')],
      'GET /courses/c2/sessions': [next('c', '2026-12-29', '09:00', '12:00')], 'GET /courses/c3/sessions': [],
    });
    const list = page.getByRole('region', { name: 'รายวิชาที่สอน' }).locator('ul.cp-rows > li');
    await expect(list.nth(0)).toContainText('กลุ่ม 001, วันนี้ 13:00, ห้อง 51106');
    await expect(list.nth(1)).toContainText('อังคาร 29 ธ.ค. 09:00, ห้อง 51106');
    await expect(list.nth(2)).toContainText('ไม่มีคาบใน 7 วันนี้');
    // โหลดคาบไม่ได้ ไม่บอกว่าไม่มีคาบ
    await expect(list.nth(3)).not.toContainText('ไม่มีคาบใน 7 วันนี้');
  });
});

test.describe('people, rules and rooms', () => {
  const person = (code: string, fullName: string | null, change: object = {}) => ({ studentCode: code, fullName, hasLoggedIn: true, faceEnrolled: true, faceImageUrl: null, ...change });
  const user = (id: string, fullName: string | null, role: string, change: object = {}) => ({ id, email: `${id}@example.test`, fullName, role, studentId: null, hasFace: false, ...change });

  test('a teacher takes a student off the course only after agreeing', async ({ context, page }) => {
    const api: Record<string, unknown> = { 'GET /courses/c1': course, 'GET /courses/c1/students': [person('66000001', 'หนึ่ง ทดสอบ'), person('66000002', null)] };
    api['DELETE /courses/c1/students/66000001'] = fail(409, 'SESSION_RUNNING', 'กำลังเช็กชื่อวิชานี้อยู่');
    const sent = await open(context, page, 'teacher', '/courses/c1/students', api);
    const row = (code: string) => page.getByRole('row').filter({ hasText: code });
    const ask = dialog(page, 'เอาออกจากวิชา?');
    await row('66000001').getByRole('button', { name: 'เอาออก' }).click();
    await expect(ask).toContainText('หนึ่ง ทดสอบ (66000001) จะไม่อยู่ในรายชื่อวิชานี้');
    await ask.getByRole('button', { name: 'ยกเลิก' }).click();
    await expect(ask).toBeHidden();
    expect(sent).toEqual([]);

    await row('66000001').getByRole('button', { name: 'เอาออก' }).click();
    await ask.getByRole('button', { name: 'เอาออก' }).click();
    await expect(alertBox(page)).toHaveText('กำลังเช็กชื่อวิชานี้อยู่');
    await expect(row('66000001')).toBeVisible();

    // คนที่ยังไม่มีชื่อบอกด้วยรหัส สำเร็จแล้วข้อความเดิมหายและรายชื่อโหลดใหม่ทันที
    api['DELETE /courses/c1/students/66000002'] = (route: Route) => { api['GET /courses/c1/students'] = [person('66000001', 'หนึ่ง ทดสอบ')]; return json(route, {}); };
    await row('66000002').getByRole('button', { name: 'เอาออก' }).click();
    await expect(ask).toContainText('66000002 จะไม่อยู่ในรายชื่อวิชานี้');
    await ask.getByRole('button', { name: 'เอาออก' }).click();
    await expect(page.getByText('เอา 66000002 ออกแล้ว')).toBeVisible();
    await expect(row('66000002')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'นักศึกษา 1 คน' })).toBeVisible();
    await expect(alertBox(page)).toHaveCount(0);
    await expect.poll(() => sent.map(([name]) => name)).toEqual(['DELETE /courses/c1/students/66000001', 'DELETE /courses/c1/students/66000002']);
  });

  test('expired photo links are asked for again, but not over and over', async ({ context, page }) => {
    let asked = 0;
    const loaded: string[] = [];
    await page.route('**/face-*.jpg', (route) => { loaded.push(new URL(route.request().url()).pathname); return route.fulfill({ status: 403 }); });
    await open(context, page, 'teacher', '/courses/c1/students', {
      'GET /courses/c1': course,
      'GET /courses/c1/students': (route: Route) => { asked += 1; return json(route, [person('66000001', 'หนึ่ง ทดสอบ', { faceImageUrl: `/face-${asked}.jpg` })]); },
    });
    await expect.poll(() => loaded).toEqual(['/face-1.jpg', '/face-2.jpg']);
    // ลิงก์ใหม่ก็ยังเปิดไม่ได้ ไม่ถามซ้ำจนกว่าจะครบครึ่งนาที
    await page.clock.runFor(5_000);
    await expect.poll(() => asked).toBe(2);
  });

  test('a teacher changes the rules of a course', async ({ context, page }) => {
    const api: Record<string, unknown> = { 'GET /courses/c1': course, 'GET /courses/c1/rules': { ...courseRules, absentAfterMin: null } };
    api['PUT /courses/c1/rules'] = fail(400, 'VALIDATION_ERROR', 'เวลาขาดต้องมากกว่าเวลาสาย');
    const sent = await open(context, page, 'teacher', '/courses/c1/rules', api);
    const save = page.getByRole('button', { name: 'บันทึก' });
    await expect(page.getByLabel('สายหลัง (นาที)')).toHaveValue('15');
    await expect(page.getByLabel('ขาดเมื่อหมดคาบ')).toBeChecked();
    // เลิกติ๊กแล้วตั้งต้นที่ 15 นาทีหลังสาย
    await page.getByLabel('ขาดเมื่อหมดคาบ').uncheck();
    await expect(page.getByLabel('ขาดหลัง (นาที)')).toHaveValue('30');
    await page.getByLabel('ขาดหลัง (นาที)').fill('10');
    await page.getByLabel('นอกห้องเกิน (นาที)').fill('5');
    await save.click();
    await expect(alertBox(page)).toHaveText('เวลาขาดต้องมากกว่าเวลาสาย');
    await expect(page.getByLabel('ขาดหลัง (นาที)')).toHaveValue('10');

    api['PUT /courses/c1/rules'] = (route: Route) => json(route, { ...route.request().postDataJSON(), lateAfterMin: 20 });
    await page.getByLabel('ขาดหลัง (นาที)').fill('40');
    await save.click();
    await expect(page.getByText('บันทึกเกณฑ์แล้ว')).toBeVisible();
    await expect(alertBox(page)).toHaveCount(0);
    await expect(save).toBeEnabled();
    // แสดงค่าที่เซิร์ฟเวอร์เก็บจริง
    await expect(page.getByLabel('สายหลัง (นาที)')).toHaveValue('20');
    await expect.poll(() => sent).toEqual([
      ['PUT /courses/c1/rules', { lateAfterMin: 15, absentAfterMin: 10, outOfRoomLimitMin: 5, maxMissed: null }],
      ['PUT /courses/c1/rules', { lateAfterMin: 15, absentAfterMin: 40, outOfRoomLimitMin: 5, maxMissed: null }],
    ]);
  });

  test('a teacher sets how many classes a student may miss before losing the exam', async ({ context, page }) => {
    const api: Record<string, unknown> = { 'GET /courses/c1': course, 'GET /courses/c1/rules': courseRules };
    api['PUT /courses/c1/rules'] = (route: Route) => json(route, route.request().postDataJSON());
    const sent = await open(context, page, 'teacher', '/courses/c1/rules', api);
    const save = page.getByRole('button', { name: 'บันทึก' });
    const limit = page.getByLabel('จำกัดจำนวนครั้งที่ขาดและลา');
    const count = page.getByLabel('ขาดและลาได้ (ครั้ง)');
    // ไม่ตั้งไว้คือไม่จำกัด
    await expect(limit).not.toBeChecked();
    await expect(count).toHaveCount(0);
    await limit.check();
    await expect(count).toHaveValue('3');
    await expect(page.getByText('นับขาดกับลารวมกัน ไม่นับคาบสอบ เกินนี้ขึ้นว่า “หมดสิทธิ์สอบ”')).toBeVisible();
    // ว่างหรือเกิน 100 ยังไม่ส่ง
    await count.fill('');
    await save.click();
    await count.fill('101');
    await save.click();
    expect(sent).toEqual([]);
    // 0 คือขาดหรือลาครั้งเดียวก็หมดสิทธิ์
    await count.fill('0');
    await save.click();
    await expect(page.getByText('บันทึกเกณฑ์แล้ว')).toBeVisible();
    await expect(save).toBeEnabled();
    await expect(limit).toBeChecked();
    await expect(count).toHaveValue('0');
    await limit.uncheck();
    await save.click();
    await expect.poll(() => sent).toEqual([
      ['PUT /courses/c1/rules', { ...rules, maxMissed: 0 }],
      ['PUT /courses/c1/rules', { ...rules, maxMissed: null }],
    ]);
    await expect(limit).not.toBeChecked();
  });

  test('an admin adds a room and it goes to its place in the list', async ({ context, page }) => {
    const api: Record<string, unknown> = { 'GET /admin/rooms': [{ id: 'r1', name: '141' }, { id: 'r3', name: '143' }] };
    api['POST /admin/rooms'] = fail(409, 'ROOM_EXISTS', 'มีห้องนี้แล้ว');
    const sent = await open(context, page, 'admin', '/admin/rooms', api);
    await expect(page.getByRole('heading', { name: '2 ห้อง' })).toBeVisible();
    await page.getByRole('searchbox').fill('999');
    await expect(page.getByText('ไม่พบห้อง')).toBeVisible();
    await page.getByRole('searchbox').fill('14');
    await expect(page.getByText('ไม่พบห้อง')).toHaveCount(0);

    const form = dialog(page, 'เพิ่มห้อง');
    await page.getByRole('button', { name: 'เพิ่มห้อง' }).click();
    await form.getByLabel('ชื่อห้อง').fill('141');
    await form.getByRole('button', { name: 'เพิ่ม', exact: true }).click();
    await expect(alertBox(form)).toHaveText('มีห้องนี้แล้ว');
    await expect(form.getByRole('button', { name: 'เพิ่ม', exact: true })).toBeEnabled();
    await form.getByRole('button', { name: 'ยกเลิก' }).click();
    await expect(form).toBeHidden();
    // เปิดใหม่ไม่มีข้อความผิดพลาดของรอบก่อน
    await page.getByRole('button', { name: 'เพิ่มห้อง' }).click();
    await expect(form).toBeVisible();
    await expect(alertBox(form)).toHaveCount(0);

    let release = () => {};
    api['POST /admin/rooms'] = async (route: Route) => { await new Promise<void>((done) => { release = done; }); return json(route, { id: 'r2', name: '142' }); };
    await form.getByLabel('ชื่อห้อง').fill('142');
    await form.getByRole('button', { name: 'เพิ่ม', exact: true }).click();
    await expect(form.getByRole('button', { name: 'กำลังเพิ่ม...' })).toBeDisabled();
    // ระหว่างบันทึกปิดไม่ได้ จะได้เห็นผล
    await page.keyboard.press('Escape');
    await expect(form).toBeVisible();
    release();
    await expect(page.getByText('เพิ่มห้อง 142 แล้ว')).toBeVisible();
    await expect(form).toBeHidden();
    await expect(page.getByRole('heading', { name: '3 ห้อง' })).toBeVisible();
    await expect(page.locator('details li strong')).toHaveText(['141', '142', '143']);
    await expect.poll(() => sent).toEqual([['POST /admin/rooms', { name: '141' }], ['POST /admin/rooms', { name: '142' }]]);
    await page.getByRole('button', { name: 'เพิ่มห้อง' }).click();
    await expect(form.getByLabel('ชื่อห้อง')).toHaveValue('');
  });

  test('a file that is not a room list says why, and a failed import can be sent again', async ({ context, page }) => {
    const api: Record<string, unknown> = { 'GET /admin/rooms': [{ id: 'r1', name: '141' }] };
    api['POST /admin/rooms/import'] = fail(503, 'DB_UNAVAILABLE', 'ลองใหม่');
    await open(context, page, 'admin', '/admin/rooms', api);
    await page.getByRole('button', { name: 'นำเข้า Excel' }).click();
    const form = dialog(page, 'นำเข้าห้องจาก Excel');
    const file = form.getByLabel('ไฟล์เลขห้อง');
    await file.setInputFiles({ name: 'rooms.csv', mimeType: 'text/csv', buffer: Buffer.from('141') });
    await expect(alertBox(form)).toHaveText('เลือกไฟล์ .xlsx ขนาดไม่เกิน 5 MB');
    await file.setInputFiles({ name: 'big.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
    await expect(alertBox(form)).toHaveText('เลือกไฟล์ .xlsx ขนาดไม่เกิน 5 MB');
    await file.setInputFiles({ name: 'broken.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('ไม่ใช่ไฟล์ Excel') });
    await expect(alertBox(form)).toHaveText('เปิดไฟล์ Excel ไม่ได้ เลือกไฟล์ใหม่');
    await file.setInputFiles('e2e/fixtures/rooms.xlsx');
    const save = form.getByRole('button', { name: /^ยืนยันเพิ่ม/ });
    await save.click();
    await expect(alertBox(form)).toHaveText('ลองใหม่');
    await expect(save).toBeEnabled();
    await form.getByRole('button', { name: 'ยกเลิก' }).click();
    await expect(save).toHaveCount(0);
    await expect(alertBox(form)).toHaveCount(0);
  });

  test('an admin resets a face or withdraws consent for the right person', async ({ context, page }) => {
    const api: Record<string, unknown> = { 'GET /admin/users': [user('u1', 'หนึ่ง ทดสอบ', 'student', { hasFace: true, studentId: '66000001' }), user('u2', null, 'teacher', { hasFace: true })] };
    api['DELETE /users/u1/face'] = fail(503, 'DB_UNAVAILABLE', 'ลองใหม่');
    const urls: string[] = [];
    page.on('request', (request) => { if (request.method() === 'DELETE') urls.push(request.url().replace(/^.*(?=\/users)/, '')); });
    await open(context, page, 'admin', '/admin/users', api);
    const row = (email: string) => page.getByRole('row').filter({ hasText: email });
    const reset = dialog(page, 'รีเซ็ตใบหน้า?');
    await row('u1@').getByRole('button', { name: 'รีเซ็ตใบหน้า' }).click();
    await expect(reset).toContainText('หนึ่ง ทดสอบ ต้องลงทะเบียนใบหน้าใหม่ในแอป');
    await reset.getByRole('button', { name: 'ยกเลิก' }).click();
    await expect(reset).toBeHidden();
    expect(urls).toEqual([]);

    await row('u1@').getByRole('button', { name: 'รีเซ็ตใบหน้า' }).click();
    await reset.getByRole('button', { name: 'รีเซ็ต', exact: true }).click();
    await expect(alertBox(page)).toHaveText('ลองใหม่');
    await expect(row('u1@')).toContainText('ลงทะเบียนแล้ว');
    api['DELETE /users/u1/face'] = {};
    await row('u1@').getByRole('button', { name: 'รีเซ็ตใบหน้า' }).click();
    await reset.getByRole('button', { name: 'รีเซ็ต', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'รีเซ็ตใบหน้าของ หนึ่ง ทดสอบ แล้ว' })).toBeVisible();
    await expect(alertBox(page)).toHaveCount(0);
    await expect(row('u1@')).toContainText('ยังไม่ลงทะเบียน');
    await expect(row('u1@').getByRole('button', { name: 'รีเซ็ตใบหน้า' })).toHaveCount(0);
    await expect(row('u2@')).toContainText('ลงทะเบียนแล้ว');

    // ถอนความยินยอมบอกเซิร์ฟเวอร์ต่างจากรีเซ็ต คนไม่มีชื่อบอกด้วยอีเมล
    api['DELETE /users/u2/face'] = {};
    const withdraw = dialog(page, 'ถอนความยินยอม?');
    await row('u2@').getByRole('button', { name: 'ถอนความยินยอม' }).click();
    await expect(withdraw).toContainText('ลบข้อมูลใบหน้าและความยินยอมของ u2@example.test');
    await withdraw.getByRole('button', { name: 'ยกเลิก' }).click();
    await expect(withdraw).toBeHidden();
    await row('u2@').getByRole('button', { name: 'ถอนความยินยอม' }).click();
    await withdraw.getByRole('button', { name: 'ถอนความยินยอม' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'ถอนความยินยอมของ u2@example.test แล้ว' })).toBeVisible();
    await expect(row('u2@')).toContainText('ยังไม่ลงทะเบียน');
    expect(urls).toEqual(['/users/u1/face', '/users/u1/face', '/users/u2/face?withdraw=1']);

    // ไปหน้าอื่นแล้วกลับมา ข้อความของครั้งก่อนไม่ค้าง
    api['GET /admin/rooms'] = [];
    await page.getByRole('link', { name: 'ห้องเรียน' }).first().click();
    await expect(page).toHaveURL(/\/admin\/rooms/);
    await page.goBack();
    await expect(row('u2@')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'แล้ว', visible: true })).toHaveCount(0);
  });
});

test.describe('teaching timetable upload', () => {
  const row = (courseCode: string, change: object = {}) => ({ courseCode, courseName: `วิชา ${courseCode}`, section: '001', teacherName: '', weekday: 1, startTime: '09:00', endTime: '12:00', roomName: '51106', ...change });
  const pdf = (name = 'table.pdf') => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-test') });
  const start = async (page: Page) => {
    await page.getByRole('button', { name: 'อัปโหลดตารางเรียน' }).click();
    return dialog(page, 'อัปโหลดตารางเรียน');
  };

  test('a file that cannot be read can be tried again, and rows can be fixed, added and removed', async ({ context, page }) => {
    const api: Record<string, unknown> = { 'GET /courses': [], 'GET /rooms': rooms };
    api['POST /teacher/timetable/preview'] = fail(502, 'OCR_FAILED', 'อ่านไฟล์นี้ไม่ได้');
    const sent = await open(context, page, 'teacher', '/courses', api);
    const form = await start(page);
    const save = form.getByRole('button', { name: 'ยืนยันสร้างวิชาและบันทึกคาบ' });
    await expect(save).toBeDisabled();
    await form.getByLabel('ไฟล์ตารางเรียน').setInputFiles({ ...pdf('big.pdf'), buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
    await expect(alertBox(form)).toHaveText('ไฟล์ต้องไม่เกิน 10 MB');
    expect(sent).toEqual([]);

    await form.getByLabel('ไฟล์ตารางเรียน').setInputFiles(pdf());
    await expect(alertBox(form)).toHaveText('อ่านไฟล์นี้ไม่ได้');
    api['POST /teacher/timetable/preview'] = { rows: [row('CE360'), row('CE401', { weekday: null, roomName: '999' })], warnings: ['อ่านวันของคาบที่ 2 ไม่ได้'] };
    await form.getByRole('button', { name: 'อ่านไฟล์อีกครั้ง' }).click();
    await expect(form.getByRole('heading', { name: 'ตรวจก่อนบันทึก 2 คาบ' })).toBeVisible();
    await expect(form.getByRole('button', { name: 'อ่านไฟล์อีกครั้ง' })).toHaveCount(0);
    await expect(form.getByText('อ่านวันของคาบที่ 2 ไม่ได้')).toBeVisible();

    const slot = (index: number) => form.getByRole('group', { name: `คาบที่ ${index}`, exact: true });
    await expect(select(slot(2), 'วัน')).toHaveValue('');
    await expect(select(slot(2), 'ห้อง').locator('option:checked')).toHaveText('999 (ยังไม่มีห้องนี้)');
    await expect(select(slot(1), 'ห้อง').locator('option', { hasText: 'ยังไม่มีห้องนี้' })).toHaveCount(0);
    await choose(page, select(slot(2), 'วัน'), 'พุธ');
    await choose(page, select(slot(1), 'วัน'), 'เลือกวัน');
    await form.getByRole('button', { name: 'เพิ่มแถว' }).click();
    await expect(form.getByRole('heading', { name: 'ตรวจก่อนบันทึก 3 คาบ' })).toBeVisible();
    await slot(3).getByLabel('รหัสวิชา').fill('CE500');
    await form.getByRole('button', { name: 'ลบแถว 1' }).click();
    await expect(slot(1).getByLabel('รหัสวิชา')).toHaveValue('CE401');
    await expect(slot(2).getByLabel('รหัสวิชา')).toHaveValue('CE500');

    // บางคาบไม่ผ่าน แก้แล้วส่งใหม่ได้ แก้เมื่อไหร่ผลเก่าหายไป
    const result = (index: number, status: string, message: string) => ({ index, status, message });
    api['POST /teacher/timetable/import'] = { results: [result(0, 'imported', 'บันทึกแล้ว'), result(1, 'failed', 'เลือกวัน')], joined: 0 };
    await save.click();
    await expect(slot(2).getByRole('status')).toHaveText('เลือกวัน');
    await expect(alertBox(form)).toHaveText('บางคาบยังไม่บันทึก แก้แล้วบันทึกอีกครั้ง');
    await expect(form.getByText('เพิ่มนักศึกษาที่ตารางเรียนตรงกันให้แล้ว')).toHaveCount(0);
    await expect.poll(() => sent.at(-1)).toEqual(['POST /teacher/timetable/import', { rows: [row('CE401', { weekday: 3, roomName: '999' }), { courseCode: 'CE500', courseName: '', section: '', teacherName: '', weekday: null, startTime: '', endTime: '', roomName: '' }] }]);
    await form.getByRole('button', { name: 'ลบแถว 2' }).click();
    await expect(alertBox(form)).toHaveCount(0);
    await expect(slot(1).getByRole('status')).toHaveText('');
    api['POST /teacher/timetable/import'] = fail(503, 'DB_UNAVAILABLE', 'ลองใหม่');
    await save.click();
    await expect(alertBox(form)).toHaveText('ลองใหม่');
    api['POST /teacher/timetable/import'] = { results: [result(0, 'imported', 'บันทึกแล้ว')], joined: 0 };
    await save.click();
    await expect(slot(1).getByRole('status')).toHaveText('บันทึกแล้ว');
    await expect(save).toBeDisabled();
    await form.getByRole('button', { name: 'เพิ่มแถว' }).click();
    await expect(slot(1).getByRole('status')).toHaveText('');
    await expect(save).toBeEnabled();
  });

  test('uploading into one course sends the file there and hides the course name', async ({ context, page }) => {
    const sent = await open(context, page, 'teacher', '/courses', {
      'GET /courses': [course], 'GET /rooms': fail(503, 'DB_UNAVAILABLE', 'ลองใหม่'), 'GET /courses/c1/sessions': [],
      'POST /teacher/timetable/preview': { rows: [row('CE360')], warnings: ['อ่านชื่อผู้สอนไม่ได้'] },
      'POST /courses/c1/timetable/preview': { rows: [row('CE360')], warnings: [] },
      'POST /courses/c1/timetable/import': { results: [{ index: 0, status: 'imported', message: 'บันทึกแล้ว' }], joined: 0 },
    });
    const form = await start(page);
    // รายชื่อห้องโหลดไม่ได้ก็ต้องบอก
    await expect(alertBox(form)).toHaveText('ลองใหม่');
    await form.getByLabel('ไฟล์ตารางเรียน').setInputFiles(pdf());
    await expect(form.getByLabel('ชื่อวิชา')).toBeVisible();
    await expect(form.getByText('วิชาที่ยังไม่มีจะสร้างให้')).toBeVisible();
    // เปลี่ยนวิชาแล้วเริ่มใหม่ ไฟล์เดิมอ่านไว้สำหรับอีกที่หนึ่ง
    await choose(page, select(form, 'นำเข้าไปที่'), 'CE360 กลุ่ม 001 การออกแบบระบบฝังตัว');
    await expect(form.getByRole('heading', { name: /^ตรวจก่อนบันทึก/ })).toHaveCount(0);
    await expect(form.getByText('อ่านชื่อผู้สอนไม่ได้')).toHaveCount(0);
    await expect(form.getByText('table.pdf')).toHaveCount(0);
    await expect(form.getByText('วิชาที่ยังไม่มีจะสร้างให้')).toHaveCount(0);
    await form.getByLabel('ไฟล์ตารางเรียน').setInputFiles(pdf());
    await expect(form.getByRole('textbox', { name: 'รหัสวิชา' })).toHaveValue('CE360');
    await expect(form.getByLabel('ชื่อวิชา')).toHaveCount(0);
    await form.getByRole('button', { name: 'ยืนยันและบันทึกตาราง' }).click();
    await expect(form.getByText('บันทึกแล้ว', { exact: true })).toBeVisible();
    await expect.poll(() => sent.map(([name]) => name)).toEqual(['POST /teacher/timetable/preview', 'POST /courses/c1/timetable/preview', 'POST /courses/c1/timetable/import']);
    // บันทึกครบแล้วปิด เปิดใหม่ว่าง
    await page.keyboard.press('Escape');
    await expect(form).toBeHidden();
    await start(page);
    await expect(form.getByRole('textbox', { name: 'รหัสวิชา' })).toHaveCount(0);
  });
});

test.describe('reports', () => {
  const counts = (present: number, late: number, absent: number, change: object = {}) => ({ present, late, absent, leave: 0, pending: 0, total: present + late + absent, ...change });
  const held = (sessionId: string, onDate: string, change: object = {}) => ({ sessionId, onDate, startsAt: at(onDate, '09:00'), endsAt: at(onDate, '12:00'), kind: 'class', title: null, roomName: '51106', counts: counts(1, 0, 1), ...change });
  const sessions = [held('s1', '2026-12-03'), held('s2', '2026-12-10', { kind: 'exam', title: null, roomName: '593', counts: counts(0, 0, 0) }), held('s3', '2026-12-17', { kind: 'exam', title: 'สอบกลางภาค', counts: counts(3, 0, 0) })];
  const pupil = (studentCode: string, fullName: string | null, own: object, statuses: Record<string, string>) => ({
    studentCode, fullName, userId: null, counts: own, totalSessions: 3, attendanceRate: 50, outOfRoomSeconds: 150,
    sessions: sessions.filter((session) => session.sessionId in statuses).map((session) => ({ ...session, status: statuses[session.sessionId] })),
  });
  const students = [
    pupil('66000003', 'ก มาครบ', counts(2, 0, 0), { s1: 'present', s3: 'late' }), pupil('66000002', 'ข ขาดบ้าง', counts(1, 0, 1), { s1: 'absent', s3: 'present' }),
    pupil('66000001', null, counts(0, 0, 2), { s1: 'pending', s2: 'leave' }), pupil('66000004', 'ค ยังไม่มีผล', counts(0, 0, 0), {}),
  ];
  const report = { course, sessions, students, summary: { totalSessions: 3, totalStudents: 4, attendanceRate: 60, counts: counts(3, 0, 2) } };

  test('the report sorts people, lists classes and colours the grid by result', async ({ context, page }) => {
    await open(context, page, 'teacher', '/courses/c1/reports', { 'GET /courses/c1': course, 'GET /courses/c1/reports/attendance': report });
    const names = page.locator('tbody tr td:first-child, tbody tr th');
    // อัตราต่ำขึ้นก่อน คนที่ยังไม่มีผลอยู่ท้าย
    await expect(names).toHaveText(['ยังไม่มีชื่อ66000001', 'ข ขาดบ้าง66000002', 'ก มาครบ66000003', 'ค ยังไม่มีผล66000004']);
    const sort = page.getByRole('combobox', { name: 'เรียงตาม' });
    await choose(page, sort, 'เรียงตามชื่อ');
    await expect(names).toHaveText(['ยังไม่มีชื่อ66000001', 'ก มาครบ66000003', 'ข ขาดบ้าง66000002', 'ค ยังไม่มีผล66000004']);

    await page.getByRole('button', { name: 'รายคาบ' }).click();
    await expect(sort).toHaveCount(0);
    await expect(names).toHaveText(['พฤหัสบดี 17 ธ.ค. 09:00, สอบกลางภาค', 'พฤหัสบดี 10 ธ.ค. 09:00, สอบ', 'พฤหัสบดี 3 ธ.ค. 09:00']);
    // คาบที่ไม่มีผลเลยไม่ใช่ 0%
    await expect(page.locator('tbody tr td:last-child')).toHaveText(['100%', '-', '50%']);

    await page.getByRole('button', { name: 'ตารางสี' }).click();
    await expect(page.locator('thead th')).toHaveText(['นักศึกษา', '3/12', '10/12', '17/12']);
    const cells = (name: string) => page.getByRole('row', { name }).getByRole('img').evaluateAll((all) => all.map((cell) => cell.getAttribute('aria-label')));
    expect(await cells('ข ขาดบ้าง')).toEqual(['ขาด', 'ไม่มีผล', 'มา']);
    expect(await cells('ก มาครบ')).toEqual(['มา', 'ไม่มีผล', 'สาย']);
    expect(await cells('66000001')).toEqual(['รอตรวจ', 'ลา', 'ไม่มีผล']);
  });

  test('the report shows classes missed out of the limit and who lost the exam', async ({ context, page }) => {
    const missed = [{ count: 3, max: 3 }, { count: 4, max: 3 }, { count: 0, max: 3 }, { count: 0, max: 3 }];
    await open(context, page, 'teacher', '/courses/c1/reports', {
      'GET /courses/c1': course, 'GET /courses/c1/reports/attendance': { ...report, students: students.map((student, index) => ({ ...student, missed: missed[index] })) },
    });
    // ตัวเลขนี้ไม่ตามตัวกรอง และไม่นับคาบสอบ ชี้ที่หัวตารางแล้วบอก
    await page.getByRole('columnheader', { name: 'ขาด+ลา' }).hover();
    await expect(page.getByText('นับทั้งวิชา ไม่นับคาบสอบ')).toBeVisible();
    const person = (name: string) => page.getByRole('row').filter({ hasText: name });
    await expect(person('ข ขาดบ้าง').getByRole('cell').nth(6)).toHaveText('4/3');
    await expect(person('ข ขาดบ้าง')).toContainText('หมดสิทธิ์สอบ');
    // ครบพอดียังสอบได้
    await expect(person('ก มาครบ').getByRole('cell').nth(6)).toHaveText('3/3');
    await expect(person('ก มาครบ')).not.toContainText('หมดสิทธิ์สอบ');
  });

  test('a report of a course with no limit has no such column', async ({ context, page }) => {
    await open(context, page, 'teacher', '/courses/c1/reports', { 'GET /courses/c1': course, 'GET /courses/c1/reports/attendance': { ...report, students: students.map((student) => ({ ...student, missed: null })) } });
    await expect(page.locator('tbody tr')).toHaveCount(4);
    await expect(page.getByRole('columnheader', { name: 'ขาด+ลา' })).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('หมดสิทธิ์สอบ');
  });

  test('the class filter only offers classes of the chosen type', async ({ context, page }) => {
    await open(context, page, 'teacher', '/courses/c1/reports', { 'GET /courses/c1': course, 'GET /courses/c1/reports/attendance': report });
    const kind = page.getByRole('combobox', { name: 'ประเภท', exact: true });
    const classes = page.getByRole('combobox', { name: 'คาบ', exact: true }).locator('option');
    await expect(classes).toHaveCount(4);
    await choose(page, kind, 'คาบสอบ');
    await expect(classes).toHaveText(['ทุกคาบ', 'พฤหัสบดี 10 ธ.ค. 09:00, สอบ', 'พฤหัสบดี 17 ธ.ค. 09:00, สอบกลางภาค']);
    await choose(page, kind, 'คาบเรียน');
    await expect(classes).toHaveText(['ทุกคาบ', 'พฤหัสบดี 3 ธ.ค. 09:00']);
  });

  test('the export page filters by weekday, room and class, and retries a failed count', async ({ context, page }) => {
    const asked: Record<string, string>[] = [];
    const preview = { fileName: 'CE360.xlsx', exportedAt: '', course, students: 4, sessions: 3, rows: 4, parts: ['summary'], summary: { kpis: [], counts: counts(3, 0, 2), info: [], rules: [], lowest: [] }, tables: [], pages: [], pageCount: 0 };
    const api: Record<string, unknown> = {
      'GET /courses/c1': course,
      'GET /courses/c1/reports/attendance': { ...report, sessions: [...sessions.map((session) => ({ ...session, endsAt: at(session.onDate, '12:00') })), held('s4', '2026-12-21', { roomName: '593' }), held('s5', '2026-12-28')] },
      'GET /courses/c1/reports/attendance/preview': fail(503, 'DB_UNAVAILABLE', 'ลองใหม่'),
    };
    await open(context, page, 'teacher', '/courses/c1/reports/export', api);
    const file = page.getByRole('complementary', { name: 'ไฟล์ที่จะได้' });
    await expect(file.getByRole('alert')).toContainText('ลองใหม่');
    await expect(file.getByRole('button', { name: 'ดูตัวอย่าง' })).toBeDisabled();
    api['GET /courses/c1/reports/attendance/preview'] = (route: Route) => { asked.push(Object.fromEntries(new URL(route.request().url()).searchParams)); return json(route, preview); };
    await file.getByRole('button', { name: 'ลองใหม่', exact: true }).click();
    await expect(file).toContainText('4 คน');
    await expect(file.getByRole('alert')).toHaveCount(0);
    await expect(file.getByRole('button', { name: 'ดูตัวอย่าง' })).toBeEnabled();

    const days = page.getByRole('group', { name: 'วันที่สอน' }).getByRole('button');
    await expect(days).toHaveText(['จันทร์', 'พฤหัสบดี']);
    await days.nth(0).click();
    await days.nth(1).click();
    await days.nth(0).click();
    await page.getByRole('group', { name: 'ห้อง', exact: true }).getByRole('button', { name: '593' }).click();
    await expect.poll(() => asked.at(-1)).toMatchObject({ days: '4', rooms: '593' });

    // รายการคาบ: ใหม่อยู่บน ไม่มีคาบที่ยังไม่ถึง และ Tab วนอยู่ในกล่อง
    const button = page.getByRole('button', { name: /^เลือกคาบ/ });
    await button.press('Enter');
    const box = page.getByRole('group', { name: 'เลือกคาบ' });
    const items = box.getByRole('checkbox');
    await expect(box.locator('label')).toHaveText([/^จันทร์ 21 ธ\.ค\./, /^พฤหัสบดี 17 ธ\.ค\., สอบกลางภาค/, /^พฤหัสบดี 10 ธ\.ค\., สอบ09:00/, /^พฤหัสบดี 3 ธ\.ค\./]);
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(box.getByRole('button', { name: 'เสร็จ' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(items.nth(1)).toBeFocused();
    await items.nth(0).check();
    await items.nth(1).check();
    await expect(box.getByRole('status')).toHaveText('เลือก 2 คาบ');
    await items.nth(0).uncheck();
    await expect(button).toContainText('พฤหัสบดี 17 ธ.ค., สอบกลางภาค');
    await expect.poll(() => asked.at(-1)?.sessions).toBe('s3');
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(button).toBeFocused();
    await button.click();
    await box.getByRole('button', { name: 'ล้าง', exact: true }).click();
    await expect(box.getByRole('status')).toHaveText('ทุกคาบ');
    await button.click();
    await expect(box).toBeHidden();
  });
});

test.describe('login window and menu', () => {
  const attempt = '11111111-2222-3333-4444-555555555555';

  test('the login window tells the page behind it and closes itself', async ({ context, page }) => {
    await page.goto('/login');
    for (const [query, error, text] of [['', null, 'ยืนยันบัญชีแล้ว กลับไปที่หน้าหลักได้เลย'], ['&error=denied', 'denied', 'เข้าสู่ระบบไม่สำเร็จ ลองใหม่']] as const) {
      await page.evaluate((id) => {
        const heard: unknown[] = [];
        Object.assign(window, { heard });
        new BroadcastChannel(`classping-login-${id}`).onmessage = (event) => heard.push(['channel', event.data]);
        window.onmessage = (event) => { if (event.data?.type === 'classping:oauth') heard.push(['opener', event.data]); };
      }, attempt);
      const [popup] = await Promise.all([context.waitForEvent('page'), page.evaluate((url) => { window.open(url); }, `/auth/popup?attempt=${attempt}${query}`)]);
      await expect(popup.getByRole('status')).toHaveText(text);
      await popup.waitForEvent('close');
      const message = { type: 'classping:oauth', attempt, error };
      const heard = () => page.evaluate(() => (window as unknown as { heard: [string, unknown][] }).heard);
      await expect.poll(async () => (await heard()).length).toBe(2);
      expect((await heard()).sort()).toEqual([['channel', message], ['opener', message]]);
    }
  });

  test('a login window that is still waiting, or has a strange code, stays open and tells nobody', async ({ context, page }) => {
    await page.goto('/login');
    for (const [query, text] of [[`?waiting=1&attempt=${attempt}`, 'กำลังเปิด Google...'], ['?attempt=../../x', 'ยืนยันบัญชีแล้ว กลับไปที่หน้าหลักได้เลย']]) {
      await page.evaluate(() => {
        Object.assign(window, { heard: [] });
        window.onmessage = (event) => { if (event.data?.type === 'classping:oauth') (window as unknown as { heard: unknown[] }).heard.push(event.data); };
      });
      const [popup] = await Promise.all([context.waitForEvent('page'), page.evaluate((url) => { window.open(url); }, `/auth/popup${query}`)]);
      await expect(popup.getByRole('status')).toHaveText(text);
      await expect(popup.getByRole('link', { name: 'กลับหน้าหลัก' })).toHaveCount(query.includes('waiting') ? 0 : 1);
      await popup.waitForTimeout(600);
      expect(popup.isClosed()).toBe(false);
      expect(await page.evaluate(() => (window as unknown as { heard: unknown[] }).heard)).toEqual([]);
      await popup.close();
    }
  });

  test('on a phone the menu takes the focus, and Escape gives it back', async ({ context, page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(context, page, 'teacher', '/courses', { 'GET /courses': [] });
    const menu = page.getByRole('button', { name: 'เปิดเมนู' });
    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#main-menu a').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(menu).toBeFocused();
  });
});

test.describe('leave requests', () => {
  const request = (id: string, status: string, onDate: string, student: object, change: object = {}) => ({
    id, status, sessionId: `s-${id}`, student: { id: `u-${id}`, studentId: null, fullName: null, ...student }, reason: `เหตุผล ${id}`, reviewNote: null, ocrText: '', ocrStatus: 'completed', createdAt: at('2026-12-20', '08:00'), attachments: [], documentDetails: null,
    session: { id: `s-${id}`, kind: 'class', title: null, courseId: 'c1', courseCode: 'CE360', courseName: 'ฝังตัว', section: null, roomName: '51106', onDate, startsAt: at(onDate, '09:00'), endsAt: at(onDate, '12:00'), cancelled: false, ...change },
  });
  const one = { studentId: '66000001', fullName: 'หนึ่ง ทดสอบ' };

  test('a teacher finds a request, sees the student’s other ones and opens them', async ({ context, page }) => {
    const all = [
      request('a', 'pending', '2026-12-28', one), request('b', 'approved', '2026-12-10', one), request('c', 'rejected', '2026-12-17', one, { kind: 'exam', title: null }),
      request('d', 'pending', '2026-12-29', { studentId: '66000002', fullName: 'สอง ทดสอบ' }, { courseCode: 'CE401' }),
      // บัญชีที่ยังไม่มีรหัส เทียบด้วยบัญชี คนที่ไม่รู้ว่าใครไม่ถูกนับรวมกัน
      request('e', 'pending', '2026-12-30', { id: 'same' }), request('f', 'approved', '2026-12-11', { id: 'same' }), request('g', 'pending', '2026-12-30', { id: null }), request('h', 'approved', '2026-12-11', { id: null }),
    ];
    await open(context, page, 'teacher', '/leave/review', { 'GET /leave-requests/review': all, 'GET /leave-requests/pending': all.filter((item) => item.status === 'pending') });
    const list = page.getByRole('region', { name: 'รายการใบลา' }).getByRole('listitem');
    const detail = page.getByRole('region', { name: 'หนึ่ง ทดสอบ' });
    const history = page.getByRole('region', { name: /^ใบลาอื่นของนักศึกษาคนนี้/ });
    const search = page.getByRole('searchbox');
    await expect(list).toHaveCount(4);
    await search.fill('ce401');
    await expect(list).toHaveText([/สอง ทดสอบ/]);
    await search.fill('66000001');
    await expect(list).toHaveText([/หนึ่ง ทดสอบ/]);
    await expect(page.getByRole('button', { name: 'ตรวจแล้ว 2' })).toBeVisible();
    await list.first().getByRole('button').click();
    await expect(detail).toContainText('จันทร์ 28 ธ.ค. 09:00–12:00, ห้อง 51106');
    await expect(history).toContainText('ใบลาอื่นของนักศึกษาคนนี้ 2 ใบ');
    await expect(history.getByRole('listitem')).toHaveText([/^พฤหัสบดี 17 ธ\.ค\.CE360, เหตุผล c/, /^พฤหัสบดี 10 ธ\.ค\.CE360, เหตุผล b/]);

    // เปิดใบเก่าจากตรงนี้ คำค้นกับแท็บที่ซ่อนใบนั้นไว้ต้องถูกล้าง
    await history.getByRole('button').first().click();
    await expect(detail).toContainText('เหตุผล c');
    await expect(detail).toContainText('09:00–12:00, สอบ, ห้อง 51106');
    await expect(search).toHaveValue('');
    await expect(list).toHaveCount(8);

    await page.locator('#request-e').getByRole('button').click();
    await expect(history.getByRole('listitem')).toHaveText([/เหตุผล f/]);
    await page.locator('#request-g').getByRole('button').click();
    await expect(page.locator('#leave-detail-title')).toHaveText('ไม่ระบุชื่อ');
    await expect(history).toHaveCount(0);

    // กดปุ่มย้อนกลับหรือลิงก์ที่เปลี่ยนแค่ # ก็เปิดใบนั้น ถ้ายังไม่ได้เลือกเอง
    await page.goto('/courses');
    await page.goto('/leave/review');
    await expect(list).toHaveCount(4);
    await page.evaluate(() => { window.location.hash = '#request-b'; });
    await expect(detail).toContainText('เหตุผล b');
    await expect(page.getByRole('button', { name: 'ตรวจแล้ว 4' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('a request says how far the reading of its document has come', async ({ context, page }) => {
    const reading = { ...request('a', 'pending', '2026-12-28', one), ocrStatus: 'pending' };
    const unread = { ...request('b', 'pending', '2026-12-29', one), ocrStatus: 'failed' };
    const read = { ...request('c', 'pending', '2026-12-30', one), ocrText: 'ใบรับรองแพทย์' };
    const all = [reading, unread, read];
    await open(context, page, 'teacher', '/leave/review', { 'GET /leave-requests/review': all, 'GET /leave-requests/pending': all });
    const detail = page.getByRole('region', { name: 'หนึ่ง ทดสอบ' });
    await page.locator('#request-a').getByRole('button').click();
    await expect(detail).toContainText('กำลังอ่านข้อความ');
    await page.locator('#request-b').getByRole('button').click();
    await expect(detail).toContainText('อ่านข้อความไม่ได้ ดูจากหลักฐานแทน');
    await page.locator('#request-c').getByRole('button').click();
    await expect(detail).toContainText('ข้อความที่อ่านได้');
    await expect(detail).not.toContainText('อ่านข้อความแล้ว');
  });
});

test.describe('course list and cameras', () => {
  test('a new course stays open with the reason when it is refused, then closes and shows in the list', async ({ context, page }) => {
    const api: Record<string, unknown> = { 'GET /courses': [], 'GET /rooms': rooms, 'POST /courses': fail(409, 'COURSE_EXISTS', 'มีวิชานี้อยู่แล้ว'), 'GET /courses/c1/sessions': [], 'GET /courses/c1/reports/attendance': null };
    await open(context, page, 'teacher', '/courses', api);
    await expect(page.getByText('ยังไม่มีวิชา', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'สร้างวิชา' }).click();
    const form = dialog(page, 'สร้างวิชา');
    await form.getByRole('textbox', { name: 'รหัสวิชา' }).fill('CE360');
    await form.getByRole('textbox', { name: 'ชื่อวิชา' }).fill('ฝังตัว');
    await form.getByRole('button', { name: 'สร้างวิชา' }).click();
    await expect(alertBox(form)).toHaveText('มีวิชานี้อยู่แล้ว');
    api['POST /courses'] = course;
    api['GET /courses'] = [course];
    await form.getByRole('button', { name: 'สร้างวิชา' }).click();
    await expect(form).toHaveCount(0);
    await expect(page.getByText('สร้างวิชา CE360 แล้ว')).toBeVisible();
    await expect(page.getByRole('region', { name: 'รายวิชาที่สอน' }).getByRole('listitem')).toHaveCount(1);
    // เปิดใหม่ต้องว่าง และปุ่มไม่ค้างว่ากำลังบันทึก
    await page.getByRole('button', { name: 'สร้างวิชา' }).click();
    await expect(form.getByRole('textbox', { name: 'รหัสวิชา' })).toHaveValue('');
    await expect(form.getByRole('button', { name: 'สร้างวิชา' })).toBeEnabled();
  });

  test('the camera page puts open cameras first and offers only what can be watched', async ({ context, page }) => {
    const day = '2026-12-24';
    const live = (id: string, start: string, end: string, change: object) => ({ id, kind: 'class', title: null, courseCode: id.toUpperCase(), courseName: 'วิชา', roomName: '51106', startsAt: at(day, start), endsAt: at(day, end), status: 'ended', cameraOpen: false, hasCamera: true, hasDoorCamera: false, canDownload: true, ...change });
    const past = [live('a1', '07:00', '08:00', {}), live('a2', '07:30', '08:30', { hasCamera: false })];
    const api: Record<string, unknown> = { 'GET /live/sessions': [...past, live('a3', '09:00', '12:00', { status: 'live', cameraOpen: true, hasCamera: false, hasDoorCamera: true }), live('a4', '13:00', '15:00', { status: 'upcoming' })] };
    await open(context, page, 'teacher', '/live', api);
    const running = page.getByRole('region', { name: 'กล้องเปิดอยู่' }).getByRole('listitem');
    await expect(running).toHaveCount(1);
    await expect(running.getByRole('link', { name: 'ดูสด' })).toHaveAttribute('href', '/live/a3');
    const others = page.getByRole('region', { name: 'คาบอื่น' }).getByRole('listitem');
    await expect(others).toHaveText([/^07:00.*ดูย้อนหลัง$/, /^07:30.*ห้องนี้ไม่มีกล้อง$/, /^13:00.*ยังไม่เริ่ม$/]);
    // ไม่มีกล้องเปิด ก็ไม่ต้องมีหัวข้อแยก
    api['GET /live/sessions'] = past;
    await page.reload();
    await expect(page.getByRole('region', { name: 'คาบเรียน' }).getByRole('listitem')).toHaveCount(2);
    await expect(page.getByText('กล้องเปิดอยู่')).toHaveCount(0);
  });
});
