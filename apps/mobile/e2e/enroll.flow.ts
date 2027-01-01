import { expect, test, type Page, type Route } from '@playwright/test';
import { button, fail, fakeCamera, json, offline, pickCard, raw, replies, setCamera, start, tab, text } from './app';

const me = { id: 'u1', email: 'student@example.test', fullName: null, role: 'student', studentId: '60000001', pdpaConsentAt: '2026-01-01' as string | null, identityVerifiedAt: null };
const POSES = ['front', 'left', 'right', 'up', 'down'];
const HINTS = ['มองตรงกล้องเพื่อเทียบกับรูปในบัตร', 'หันหน้าไปทางซ้าย แล้วค้างไว้', 'หันหน้าไปทางขวา แล้วค้างไว้', 'เงยหน้าเล็กน้อย แล้วค้างไว้', 'ก้มหน้าเล็กน้อย แล้วค้างไว้'];
const status = (count: number) => ({ done: POSES.slice(0, count), complete: count === 5, verified: count > 0 });

// ระบบจำลอง: จำว่าสแกนถึงมุมไหน answer คืนคำตอบอื่นแทนได้
async function openScan(page: Page, { passed = 0, camera = 'granted', answer = () => undefined, user = me }: {
  passed?: number; camera?: 'granted' | 'prompt' | 'denied'; answer?: (pose: string, turn: number) => ((route: Route) => unknown) | undefined; user?: typeof me;
} = {}) {
  const sent: { pose: string; body: string; at: number }[] = [];
  let count = passed;
  const take = (pose: string) => async (route: Route) => {
    sent.push({ pose, body: route.request().postData() ?? '', at: await page.evaluate(() => Date.now()) });
    const other = answer(pose, sent.length);
    if (other) return other(route);
    count = Math.max(count, POSES.indexOf(pose) + 1);
    return json(route, status(count));
  };
  await fakeCamera(page, camera);
  const api = await start(page, { api: replies({
    'GET /me': user, 'GET /me/face': (route: Route) => json(route, status(count)),
    'POST /me/identity': take('front'),
    ...Object.fromEntries(POSES.slice(1).map(pose => [`PUT /me/face/${pose}`, take(pose)])),
  }) });
  await expect(page.getByText(/^(ออกจากระบบ|ไม่ยินยอม)$/).first()).toBeAttached();
  return { api, sent, poses: () => sent.map(({ pose }) => pose) };
}
// ข้ามเวลาพักระหว่างมุม
const skip = (page: Page, ms: number) => page.clock.runFor(ms);
// สลับไปแอปอื่นหรือกลับมา
const turnTo = (page: Page, state: 'hidden' | 'visible') => page.evaluate((state) => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, state);
const progress = (page: Page, count: number) => text(page, `สำเร็จ ${count} จาก 5 มุม`);

test('ลงทะเบียนครบตั้งแต่ยินยอม เลือกบัตร สแกน 5 มุม จนเข้าหน้าหลัก', async ({ page }) => {
  const { api, sent, poses } = await openScan(page, { user: { ...me, pdpaConsentAt: null } });
  // กดยินยอมแล้วเน็ตหลุด บอกและกดใหม่ได้
  api['POST /me/consent'] = offline;
  await button(page, 'ยินยอม').click();
  await expect(page.getByRole('alert')).toBeVisible();
  api['POST /me/consent'] = me;
  await button(page, 'ยินยอม').click();
  await expect(text(page, 'ยืนยันบัตรนักศึกษา')).toBeVisible();
  // ยืนยันบัตรแล้วบัญชีได้ชื่อจากบัตร
  api['GET /me'] = { ...me, fullName: 'ชื่อ จากบัตร', identityVerifiedAt: '2026-12-24' };
  await expect(page.getByRole('alert')).toHaveCount(0);
  await pickCard(page);
  // กล้องเปิดแล้วถ่ายเอง ไม่ต้องกด ขอแต่ละมุมตามลำดับและส่งมุมละครั้ง
  for (const [index, hint] of HINTS.entries()) {
    await expect(text(page, hint)).toBeVisible();
    await expect(page.getByText('สแกนใบหน้า', { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect.poll(() => poses()).toEqual(POSES.slice(0, index + 1));
    if (index < 4) {
      await expect(progress(page, index + 1)).toBeVisible();
      await expect(text(page, 'กำลังสแกน…')).toBeVisible();
      await skip(page, 1300);
    }
  }
  await expect(button(page, /คาบถัดไป/)).toBeVisible();
  // รูปแรกส่งคู่กับบัตรและวันที่จับภาพ รูปที่เหลือส่งแค่ใบหน้า
  for (const field of ['name="card"', 'name="face"', 'name="cardTakenOn"', '2026-12-24']) expect(sent[0].body).toContain(field);
  for (const { body } of sent.slice(1)) { expect(body).toContain('name="image"'); expect(body).not.toContain('card'); }
  // มีเวลาให้เปลี่ยนท่า
  for (let index = 1; index < 5; index += 1) expect(sent[index].at - sent[index - 1].at).toBeGreaterThanOrEqual(1200);
  await skip(page, 5000);
  await expect.poll(() => sent).toHaveLength(5);
  await tab(page, 'บัญชี').click();
  await expect(text(page, 'ชื่อ จากบัตร')).toBeVisible();
});

test('ปิดแอปกลางทางแล้วกลับมา สแกนต่อจากมุมที่ค้าง ไม่ต้องส่งบัตรใหม่', async ({ page }) => {
  const { poses } = await openScan(page, { passed: 3 });
  await expect(text(page, HINTS[3])).toBeVisible();
  // วงรอบหน้าเขียวเฉพาะซ้ายกับขวาที่ผ่านแล้ว
  await expect(page.locator('path[stroke="#82D9BC"]')).toHaveCount(2);
  await expect.poll(() => poses()).toEqual(['up']);
  await expect(progress(page, 4)).toBeVisible();
});

test('ท่าไม่ตรงบอกเหตุผลแล้วถ่ายมุมเดิมใหม่เอง ส่งถี่ไปก็รอก่อน', async ({ page }) => {
  const { poses } = await openScan(page, { passed: 1, answer: (_pose, turn) =>
    turn === 1 ? fail(422, 'POSE_WRONG', 'ยังหันไม่พอ หันซ้ายอีกนิด') : turn === 2 ? fail(429, 'RATE_LIMITED', 'ส่งบ่อยเกินไป รอสักครู่') : undefined });
  await expect(text(page, 'ส่งบ่อยเกินไป รอสักครู่')).toBeVisible();
  await expect(text(page, HINTS[1])).toBeVisible();
  await expect.poll(() => poses()).toEqual(['left', 'left']);
  await skip(page, 9000);
  await expect.poll(() => poses()).toHaveLength(2);
  await skip(page, 1200);
  await expect(progress(page, 2)).toBeVisible();
  // ผ่านแล้วข้อความเก่าหาย
  await expect(text(page, 'ส่งบ่อยเกินไป รอสักครู่')).toHaveCount(0);
  await expect(text(page, 'กำลังสแกน…')).toBeVisible();
});

test('เทียบหน้ากับบัตรไม่ผ่าน เว้นระยะก่อนส่งใหม่ ไม่ให้ชนเพดานของระบบ', async ({ page }) => {
  const { sent, poses } = await openScan(page, { answer: (_pose, turn) => turn === 1 ? fail(422, 'FACE_MISMATCH', 'ใบหน้าไม่ตรงกับบัตร') : undefined });
  await pickCard(page);
  await expect(text(page, 'ใบหน้าไม่ตรงกับบัตร')).toBeVisible();
  await skip(page, 5000);
  await expect.poll(() => poses()).toEqual(['front']);
  await skip(page, 2000);
  await expect(progress(page, 1)).toBeVisible();
  expect(sent[1].at - sent[0].at).toBeGreaterThanOrEqual(6500);
});

for (const [name, reply, message] of [
  ['บัตรไม่ใช่ของวันนี้', fail(422, 'CARD_NOT_TODAY', 'ใช้ภาพบัตรของวันนี้'), 'ใช้ภาพบัตรของวันนี้'],
  ['อ่านบัตรไม่ออก', fail(422, 'CARD_UNREADABLE', 'อ่านบัตรไม่ได้ เลือกภาพใหม่'), 'อ่านบัตรไม่ได้ เลือกภาพใหม่'],
  ['ใบหน้านี้ลงทะเบียนกับบัญชีอื่นแล้ว', fail(409, 'FACE_ALREADY_ENROLLED', 'ใบหน้านี้ลงทะเบียนแล้ว'), 'ใบหน้านี้ลงทะเบียนแล้ว'],
  ['ภาพบัตรใหญ่เกิน', fail(413, 'FILE_TOO_LARGE', 'ไฟล์ใหญ่'), 'ภาพบัตรใหญ่เกินไป ใช้ภาพหน้าจอบัตรแทนรูปถ่าย'],
] as const) {
  test(`${name} กลับไปหน้าเลือกบัตรพร้อมบอกเหตุผล เลือกใหม่แล้วสแกนต่อได้`, async ({ page }) => {
    const { poses } = await openScan(page, { answer: (_pose, turn) => turn === 1 ? reply : undefined });
    await pickCard(page);
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(button(page, 'เลือกภาพบัตรนักศึกษา')).toBeEnabled();
    await skip(page, 8000);
    await expect.poll(() => poses()).toEqual(['front']);
    await pickCard(page);
    await expect(progress(page, 1)).toBeVisible();
  });
}

test('เน็ตหลุดระหว่างสแกน หยุดและให้กดลองอีกครั้ง แล้วทำต่อจากมุมเดิม', async ({ page }) => {
  let broken = true;
  const { poses } = await openScan(page, { passed: 2, answer: () => broken ? offline : undefined });
  await expect(page.getByRole('alert')).toBeVisible();
  await skip(page, 8000);
  await expect.poll(() => poses()).toEqual(['right']);
  broken = false;
  await button(page, 'ลองอีกครั้ง').click();
  await expect(progress(page, 3)).toBeVisible();
  await expect.poll(() => poses()).toEqual(['right', 'right']);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('กล้องถ่ายไม่ติดลองใหม่เองสามครั้งก่อนบอก กล้องใช้ได้แล้วกดสแกนต่อ', async ({ page }) => {
  const { api, poses } = await openScan(page, { user: { ...me, pdpaConsentAt: null }, passed: 1 });
  await setCamera(page, { broken: true });
  api['POST /me/consent'] = me;
  await button(page, 'ยินยอม').click();
  await expect(text(page, HINTS[1])).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await skip(page, 1500);
  await expect(page.getByRole('alert')).toHaveText('ถ่ายรูปไม่สำเร็จ ลองใหม่');
  expect(poses()).toEqual([]);
  await setCamera(page, { broken: false });
  await button(page, 'ลองอีกครั้ง').click();
  await expect(progress(page, 2)).toBeVisible();
});

test('สลับไปแอปอื่นหยุดถ่าย กลับมาแล้วสแกนต่อเอง', async ({ page }) => {
  const { poses } = await openScan(page, { passed: 1 });
  await expect(progress(page, 2)).toBeVisible();
  await turnTo(page, 'hidden');
  await skip(page, 5000);
  await expect.poll(() => poses()).toEqual(['left']);
  await turnTo(page, 'visible');
  await skip(page, 500);
  await expect(progress(page, 3)).toBeVisible();
  await expect.poll(() => poses()).toEqual(['left', 'right']);
});

test('ลงทะเบียนครบจากเครื่องอื่นไปแล้ว เข้าแอปได้เลย', async ({ page }) => {
  const { api } = await openScan(page, { passed: 1, answer: () => fail(409, 'ALREADY_ENROLLED', 'ลงทะเบียนครบแล้ว') });
  api['GET /me/face'] = status(5);
  await expect(button(page, /คาบถัดไป/)).toBeVisible();
});

test('แอดมินถอนการยืนยันระหว่างสแกน กลับไปเลือกบัตรใหม่', async ({ page }) => {
  await openScan(page, { passed: 1, answer: () => fail(403, 'IDENTITY_REQUIRED', 'ยืนยันบัตรก่อน') });
  await expect(button(page, 'เลือกภาพบัตรนักศึกษา')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('ยืนยันบัตรก่อน');
});

test('ขออนุญาตใช้กล้องก่อนเปิด กดอนุญาตแล้วเริ่มสแกน', async ({ page }) => {
  const { poses } = await openScan(page, { passed: 1, camera: 'prompt' });
  await expect(text(page, 'พร้อมสแกนใบหน้า')).toBeVisible();
  expect(poses()).toEqual([]);
  await setCamera(page, { state: 'denied' });
  await button(page, 'อนุญาตใช้กล้อง').click();
  await expect(text(page, 'พร้อมสแกนใบหน้า')).toBeVisible();
  // ไปเปิดสิทธิ์ในการตั้งค่าแล้วกลับมา ไม่ต้องกดซ้ำ
  await setCamera(page, { state: 'granted' });
  await turnTo(page, 'hidden');
  await skip(page, 1000);
  await turnTo(page, 'visible');
  await expect(progress(page, 2)).toBeVisible();
});

test('เปลี่ยนภาพบัตรได้จนกว่าจะเทียบหน้าผ่าน ผ่านแล้วไม่มีให้เปลี่ยน', async ({ page }) => {
  let ready = false;
  const { poses } = await openScan(page, { answer: () => ready ? undefined : fail(422, 'FACE_NOT_FOUND', 'ไม่พบใบหน้า') });
  await pickCard(page);
  await expect(text(page, 'ไม่พบใบหน้า')).toBeVisible();
  await button(page, 'เปลี่ยนภาพบัตร').click();
  await expect(text(page, 'เลือกภาพบัตรใหม่ได้เลย')).toBeVisible();
  const before = poses().length;
  await skip(page, 10_000);
  await expect.poll(() => poses()).toHaveLength(before);
  ready = true;
  await pickCard(page);
  await expect(progress(page, 1)).toBeVisible();
  await expect(page.getByRole('button', { name: 'เปลี่ยนภาพบัตร' })).toHaveCount(0);
});

test('ไม่เลือกภาพหรือเลือกไฟล์ที่เปิดไม่ได้ อยู่หน้าเดิมและเลือกใหม่ได้', async ({ page }) => {
  const { poses } = await openScan(page);
  await pickCard(page, { buffer: Buffer.from('ไม่ใช่รูป') });
  await expect(page.getByRole('alert')).toHaveText('เปิดภาพไม่สำเร็จ ลองเลือกใหม่อีกครั้ง');
  await expect(button(page, 'เลือกภาพบัตรนักศึกษา')).toBeEnabled();
  expect(poses()).toEqual([]);
  await pickCard(page, { name: 'บัตร.png' });
  await expect(progress(page, 1)).toBeVisible();
});

test('ไม่ยินยอมแล้วออกจากระบบได้ หรือกลับไปอ่านแล้วยินยอมทีหลังก็ได้', async ({ page }) => {
  const { api } = await openScan(page, { user: { ...me, pdpaConsentAt: null } });
  api['POST /me/consent'] = me;
  await button(page, 'ไม่ยินยอม').click();
  await button(page, 'กลับไปอ่านอีกครั้ง').click();
  await button(page, 'ยินยอม').click();
  await expect(button(page, 'เลือกภาพบัตรนักศึกษา')).toBeVisible();
  await page.reload();
  await button(page, 'ไม่ยินยอม').click();
  await button(page, 'ออกจากระบบ').click();
  await expect(button(page, 'เข้าสู่ระบบด้วย Google')).toBeVisible();
  await expect(tab(page, 'บัญชี')).toHaveCount(0);
});

for (const [name, options, settled] of [['เลือกบัตร', {}, null], ['ขออนุญาตกล้อง', { passed: 1, camera: 'prompt' }, null], ['สแกน', { passed: 1, answer: () => offline }, 'ลองอีกครั้ง']] as const) {
  test(`ออกจากระบบจากหน้า${name}ได้`, async ({ page }) => {
    await openScan(page, options);
    // ส่งไม่สำเร็จแล้วปุ่มข้างล่างเลื่อนลง กดตอนกำลังเลื่อนจะไม่ติด
    if (settled) await expect(button(page, settled)).toBeVisible();
    await button(page, 'ออกจากระบบ').click();
    await expect(button(page, 'เข้าสู่ระบบด้วย Google')).toBeVisible();
  });
}
