import { beforeEach, expect, it, vi } from 'vitest';
import { keyboardEvent, keyboardListeners, mount, phone, setStill, startClock, wait } from '../testing/phone';

vi.mock('react-native', async () => (await import('../testing/phone')).reactNative());
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaFrame: vi.fn(), useSafeAreaInsets: vi.fn() }));
const { useReveal } = await import('./typing');
const { useReducedMotion } = await import('./motion');

beforeEach(async () => { startClock(); phone.os = 'android'; await mount(useReducedMotion, undefined); setStill(false); });

type Input = Parameters<ReturnType<typeof useReveal>['typing']['focus']>[0];
// ช่องพิมพ์สูง 50 อยู่ห่างจากต้นหน้า y
const input = (y: number, height = 50) => ({ measureLayout: (_content: unknown, done: (...box: number[]) => void) => done(0, y, 300, height) }) as unknown as Input;

// หน้าเลื่อนเริ่มที่ 100 จากขอบจอ สูง 700 หัวหน้าบังไป 60
async function openForm() {
  const scrollTo = vi.fn();
  const native = { measureInWindow: (done: (...box: number[]) => void) => done(0, 100, 400, 700) };
  const scroll = { current: { scrollTo, getInnerViewRef: () => ({}), getNativeScrollRef: () => native } } as never;
  const form = await mount(({ top }: { top: number }) => useReveal(scroll, top), { top: 60 });
  await wait(16);
  return { get form() { return form.out.current; }, scrollTo, update: form.update, unmount: form.unmount };
}
const opens = (name: string, screenY: number) => keyboardEvent(name, { endCoordinates: { screenY } });

it('Android แป้นพิมพ์ขึ้นแล้วหน้าเลื่อนให้เห็นช่องที่แตะ', async () => {
  const { form, scrollTo } = await openForm();
  form.typing.focus(input(600));
  expect(scrollTo).not.toHaveBeenCalled();
  opens('keyboardDidShow', 500);
  await wait(59);
  expect(scrollTo).not.toHaveBeenCalled();
  await wait(2);
  // ช่องจบที่ 650 เว้นใต้ 20 ที่ว่างเหนือแป้นคือ 500-100
  expect(scrollTo.mock.calls).toEqual([[{ y: 270, animated: true }]]);
});

it('เว้นท้ายหน้าเท่าส่วนที่โดนบัง ปิดแป้นพิมพ์แล้วคืน', async () => {
  const page = await openForm();
  opens('keyboardDidShow', 500);
  await wait(100);
  // ยังไม่ได้แตะช่องไหน ไม่ต้องเว้นและไม่เลื่อน
  expect([page.form.covered, page.scrollTo.mock.calls]).toEqual([0, []]);
  keyboardEvent('keyboardDidHide');
  page.form.typing.focus(input(600));
  opens('keyboardDidShow', 500);
  await wait(100);
  expect(page.form.covered).toBe(300);
  opens('keyboardDidShow', 900);
  await wait(100);
  expect(page.form.covered).toBe(0);
  opens('keyboardDidShow', 500);
  keyboardEvent('keyboardDidHide');
  page.scrollTo.mockClear();
  await wait(100);
  expect(page.form.covered).toBe(0);
  // แป้นปิดไปแล้ว แตะช่องใหม่รอแป้นขึ้นก่อน
  page.form.typing.focus(input(650));
  expect(page.scrollTo).not.toHaveBeenCalled();
});

it('แตะช่องต่อไปหน้าเลื่อนตามทันที ช่องที่เห็นอยู่แล้วไม่เลื่อน', async () => {
  const page = await openForm();
  page.form.typing.focus(input(600));
  opens('keyboardDidShow', 500);
  await wait(100);
  page.form.offset.current = 270;
  page.scrollTo.mockClear();
  page.form.typing.focus(input(560));
  expect(page.scrollTo).not.toHaveBeenCalled();
  page.form.typing.focus(input(700));
  expect(page.scrollTo).toHaveBeenLastCalledWith({ y: 370, animated: true });
  // หัวหน้าสูงขึ้น ช่องที่อยู่ใต้หัวต้องเลื่อนลงมาพ้น
  await page.update({ top: 160 });
  page.form.typing.focus(input(400));
  expect(page.scrollTo).toHaveBeenLastCalledWith({ y: 192, animated: true });
});

it('พิมพ์หลายบรรทัดจนช่องโต หน้าเลื่อนตามเฉพาะช่องที่พิมพ์อยู่', async () => {
  const page = await openForm();
  const first = input(600), second = input(200);
  page.form.typing.focus(first);
  opens('keyboardDidShow', 500);
  await wait(100);
  page.scrollTo.mockClear();
  page.form.typing.grow(second);
  expect(page.scrollTo).not.toHaveBeenCalled();
  page.form.typing.grow(first);
  expect(page.scrollTo).toHaveBeenCalledTimes(1);
  // ออกจากช่องอื่นไม่ลืมช่องนี้ ออกจากช่องนี้แล้วไม่เลื่อนอีก
  page.form.typing.blur(second);
  page.form.typing.grow(first);
  expect(page.scrollTo).toHaveBeenCalledTimes(2);
  page.form.typing.blur(first);
  page.form.typing.grow(first);
  expect(page.scrollTo).toHaveBeenCalledTimes(2);
  // กล่องสูงกว่าที่ว่าง พิมพ์ต่อท้ายให้ตามบรรทัดล่างสุด
  const tall = input(300, 600);
  page.form.typing.focus(tall);
  expect(page.scrollTo).toHaveBeenCalledTimes(2);
  page.form.typing.grow(tall);
  expect(page.scrollTo).toHaveBeenLastCalledWith({ y: 520, animated: true });
});

it('วัดช่องเสร็จหลังย้ายไปช่องอื่นแล้ว ไม่เลื่อนกลับไปช่องเก่า', async () => {
  const page = await openForm();
  page.form.typing.focus(input(10));
  opens('keyboardDidShow', 500);
  await wait(100);
  page.scrollTo.mockClear();
  let measured: (...box: number[]) => void = () => {};
  page.form.typing.focus({ measureLayout: (_content: unknown, done: typeof measured) => { measured = done; } } as unknown as Input);
  page.form.typing.focus(input(20));
  measured(0, 900, 300, 50);
  expect(page.scrollTo).not.toHaveBeenCalled();
});

it('iPhone เลื่อนพร้อมแป้นพิมพ์และไม่เว้นท้ายหน้า ลดการเคลื่อนไหวไว้ก็ไม่ไหล', async () => {
  phone.os = 'ios';
  const page = await openForm();
  expect(keyboardListeners()).toEqual(['keyboardWillHide', 'keyboardWillShow']);
  page.form.typing.focus(input(600));
  opens('keyboardWillShow', 500);
  expect(page.scrollTo.mock.calls).toEqual([[{ y: 270, animated: true }]]);
  expect(page.form.covered).toBe(0);
  setStill(true);
  page.form.typing.focus(input(600));
  expect(page.scrollTo).toHaveBeenLastCalledWith({ y: 270, animated: false });
  await page.unmount();
  expect(keyboardListeners()).toEqual([]);
});

it('บนเว็บไม่ยุ่งกับแป้นพิมพ์', async () => {
  phone.os = 'web';
  const page = await openForm();
  expect(keyboardListeners()).toEqual([]);
  await page.unmount();
});
