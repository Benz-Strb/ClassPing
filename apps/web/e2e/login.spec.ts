import { expect, test, type Page } from '@playwright/test';

const button = (page: Page) => page.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' });
const ticked = (page: Page) => page.locator('.signin-room [data-zone="cell"][data-on]');

async function openRoom(page: Page) {
  await page.goto('/login');
  await expect(page.locator('.signin-room [data-zone="seat"]').first()).toBeAttached();
}

// ชี้ตรงจุดที่มองเห็นของชิ้นนั้นจริงๆ ไม่ใช่จุดที่มีอย่างอื่นบังอยู่
async function pointAt(page: Page, zone: string, key = '') {
  const spot = await page.evaluate(([name, id]) => {
    for (const group of document.querySelectorAll(`.signin-room [data-zone="${name}"]${id && `[data-key="${id}"]`}`)) {
      const box = group.getBoundingClientRect();
      for (let i = 1; i < 400; i++) {
        const x = box.left + box.width * (i % 20) / 20, y = box.top + box.height * Math.floor(i / 20) / 20;
        if (document.elementFromPoint(x, y)?.closest('[data-zone]') === group) return { x, y, key: group.getAttribute('data-key') };
      }
    }
    return null;
  }, [zone, key]);
  if (!spot) throw new Error(`ไม่เห็น ${zone} บนจอ`);
  await page.mouse.move(spot.x, spot.y);
  return spot.key!;
}

for (const [width, height] of [[1920, 1080], [1440, 900], [1366, 650], [1024, 768], [844, 390], [820, 1180], [393, 852], [360, 640]]) {
  test(`the sign-in button sits on the board without covering the check boxes: ${width}x${height}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height });
    await openRoom(page);
    const found = await page.evaluate(() => {
      const box = (element: Element) => { const { left, top, right, bottom } = element.getBoundingClientRect(); return { left, top, right, bottom }; };
      const inside = (small: DOMRect | ReturnType<typeof box>, big: ReturnType<typeof box>) => small.left >= big.left && small.right <= big.right && small.top >= big.top && small.bottom <= big.bottom;
      const board = box(document.querySelector('.signin-board')!), form = [...document.querySelector('.signin-form')!.children].map(box), cells = [...document.querySelectorAll('.signin-room [data-zone="cell"]')].map(box);
      const base = getComputedStyle(document.querySelector('.signin-backdrop')!, '::before');
      return {
        off: Math.max(...(['left', 'top', 'right', 'bottom'] as const).map((side) => Math.abs(box(document.querySelectorAll('.signin-room [data-zone="board"] > path')[2])[side] - board[side]))),
        // กระดานเปล่าที่เห็นก่อนวาดห้อง ต้องอยู่ที่เดียวกัน ไม่งั้นหน้าจะขยับตอนโหลด
        jump: Math.abs(parseFloat(base.top) - board.top) + Math.abs(parseFloat(base.height) - (board.bottom - board.top)),
        outside: [...form, ...cells].filter((item) => !inside(item, board)).length,
        covered: cells.filter((cell) => form.some((item) => cell.left < item.right && cell.right > item.left && cell.top < item.bottom && cell.bottom > item.top)).length,
        sideways: document.documentElement.scrollWidth - innerWidth,
        cells: cells.length,
      };
    });
    expect(found).toMatchObject({ outside: 0, covered: 0, sideways: 0 });
    expect(found.off).toBeLessThan(1);
    expect(found.jump).toBeLessThan(1);
    expect(found.cells).toBeGreaterThan(6);
  });
}

test('the board grows with a long error and the room follows it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(() => { window.open = () => null; });
  await openRoom(page);
  const heights = () => page.evaluate(() => [document.querySelector('.signin-board')!, document.querySelectorAll('.signin-room [data-zone="board"] > path')[2]].map((item) => Math.round(item.getBoundingClientRect().height)));
  const [before] = await heights();
  await button(page).click();
  const alert = page.getByRole('main').getByRole('alert');
  await expect(alert).toBeVisible();
  await expect.poll(async () => { const [board, drawn] = await heights(); return board > before && board === drawn; }).toBe(true);
  const cells = await page.locator('.signin-room [data-zone="cell"]').first().boundingBox(), last = await page.locator('.signin-form').boundingBox();
  expect(cells!.y).toBeGreaterThan(last!.y + last!.height);
});

test('the class is called one by one, then stays quiet', async ({ page }) => {
  await page.clock.install();
  await openRoom(page);
  await page.clock.runFor(1500);
  await expect(ticked(page)).toHaveCount(0);
  await page.clock.runFor(3000);
  expect(await ticked(page).count()).toBeGreaterThan(0);
  await page.clock.runFor(30_000);
  const done = await ticked(page).count();
  expect(done).toBe(12);
  await expect(page.locator('.signin-room [data-part="mark"]')).not.toHaveAttribute('data-on');
  await page.clock.runFor(30_000);
  await expect(ticked(page)).toHaveCount(done);
});

test('everything in the room answers the pointer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openRoom(page);
  // ชิ้นไหนขยับดูจากภาพของชิ้นนั้นเอง
  for (const [zone, part] of [['window', 'cloud-near'], ['door', 'door-leaf'], ['plan', 'plan-block'], ['plant', 'leaf'], ['teacher', 'teacher-fore'], ['camera', 'camera-lens'], ['board', 'curve']]) {
    const look = () => page.locator(`.signin-room [data-part="${part}"]`).first().evaluate((group) => group.outerHTML);
    const before = await look();
    await pointAt(page, zone);
    await expect.poll(look, { message: zone }).not.toBe(before);
  }
  await pointAt(page, 'bag');
  await expect(page.locator('.signin-room [data-zone="bag"][transform]')).toHaveCount(1);

  const key = await pointAt(page, 'seat');
  await expect(page.locator(`.signin-room [data-zone="cell"][data-key="${key}"]`)).toHaveAttribute('data-on');
  await expect(page.locator('.signin-room [data-part="mark"]')).toHaveAttribute('data-on');
});

for (const how of ['pointer', 'keyboard'] as const) {
  test(`choosing the sign-in button makes the whole class raise a hand: ${how}`, async ({ page }) => {
    await openRoom(page);
    if (how === 'pointer') await button(page).hover();
    else { await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await expect(button(page)).toBeFocused(); }
    await expect(ticked(page)).toHaveCount(await page.locator('.signin-room [data-zone="cell"]').count());
    const heads = () => page.locator('.signin-room [data-zone="seat"] [data-part="head"]').evaluateAll((all) => all.map((head) => parseFloat(/rotate\((.+?)\)/.exec(head.getAttribute('transform')!)![1])));
    await expect.poll(async () => (await heads()).every((turn) => turn === -4)).toBe(true);
    if (how === 'pointer') await page.mouse.move(5, 5);
    else await button(page).blur();
    await expect.poll(async () => (await heads()).every((turn) => turn === 0)).toBe(true);
  });
}

test('the logo clock rings once per visit of the pointer and the logo box stays put', async ({ page }) => {
  await openRoom(page);
  const logo = page.getByRole('heading', { name: 'ClassPing' });
  const running = () => logo.evaluate((element) => element.getAnimations({ subtree: true }).length);
  expect(await running()).toBe(0);
  const before = await logo.boundingBox();
  await logo.hover();
  expect(await running()).toBe(4);
  expect(await logo.boundingBox()).toEqual(before);
  await page.mouse.move(5, 5);
  await logo.hover();
  expect(await running()).toBe(4);
  await expect.poll(running).toBe(0);
});

test('with reduced motion the room is a still picture', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openRoom(page);
  await expect(page.locator('.signin-room [data-part="mark"]')).toHaveAttribute('data-on');
  await expect(page.locator('.signin-room [data-zone="cell"]:not([data-on])')).toHaveCount(0);
  const picture = () => page.locator('.signin-room').evaluate((room) => room.outerHTML);
  const before = await picture();
  for (const zone of ['door', 'teacher', 'seat']) await pointAt(page, zone);
  const logo = page.getByRole('heading', { name: 'ClassPing' });
  await logo.hover();
  await button(page).hover();
  expect(await logo.evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
  await page.waitForTimeout(300);
  expect(await picture()).toBe(before);
});
