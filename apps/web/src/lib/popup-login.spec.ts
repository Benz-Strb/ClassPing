import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { oauth, signOut, apiFetch } = vi.hoisted(() => ({ oauth: vi.fn(), signOut: vi.fn(), apiFetch: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { auth: { signInWithOAuth: oauth, signOut } } }));
vi.mock('./api', () => ({ apiFetch }));
import { signInWithGooglePopup } from './popup-login';

const attempt = '11111111-1111-4111-8111-111111111111';
const popup = { close: vi.fn(), resizeTo: vi.fn(), moveTo: vi.fn(), focus: vi.fn(), location: { replace: vi.fn() } };
const listeners = new Map<string, (event: unknown) => void>();
let channel: { onmessage: ((event: { data: unknown }) => void) | null; close: ReturnType<typeof vi.fn> };
let open: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  listeners.clear();
  channel = { onmessage: null, close: vi.fn() };
  open = vi.fn(() => popup);
  vi.stubGlobal('crypto', { randomUUID: () => attempt });
  vi.stubGlobal('document', { cookie: '' });
  vi.stubGlobal('BroadcastChannel', vi.fn(function () { return channel; }));
  vi.stubGlobal('window', {
    open, screen: { availWidth: 1440, availHeight: 900 }, screenX: 0, screenY: 0, outerWidth: 1440, outerHeight: 900,
    location: { origin: 'http://localhost:3000', protocol: 'http:' }, setTimeout: globalThis.setTimeout,
    addEventListener: (name: string, listener: (event: unknown) => void) => listeners.set(name, listener),
    removeEventListener: (name: string) => listeners.delete(name),
  });
  oauth.mockResolvedValue({ data: { url: 'https://accounts.google.com/test' }, error: null });
  apiFetch.mockResolvedValue({ id: 'teacher-1', role: 'teacher' });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const result = () => ({ type: 'classping:oauth', attempt, error: null });

it('เปิด popup ทันทีใน click แล้วตรวจสิทธิ์ API ก่อนยืนยันสำเร็จ', async () => {
  const promise = signInWithGooglePopup(new AbortController().signal);
  expect(open).toHaveBeenCalledWith('/auth/popup?waiting=1', `classping-google-${attempt}`, expect.stringContaining('popup=yes'));
  expect(open.mock.calls[0][2]).toContain('width=480,height=660');
  expect(popup.resizeTo).toHaveBeenCalledWith(480, 660);
  expect(popup.moveTo).toHaveBeenCalledWith(480, 120);
  expect(popup.focus).toHaveBeenCalled();
  await Promise.resolve();
  expect(popup.location.replace).toHaveBeenCalledWith('https://accounts.google.com/test');
  channel.onmessage?.({ data: result() });
  await expect(promise).resolves.toMatchObject({ role: 'teacher' });
  expect(apiFetch).toHaveBeenCalledWith('/me', expect.objectContaining({ signal: expect.any(AbortSignal) }));
  expect(channel.close).toHaveBeenCalled();
  expect(popup.close).toHaveBeenCalled();
});

it('ไม่ยอมรับ message ต่าง origin, ต่างหน้าต่าง หรือคนละ attempt', async () => {
  const controller = new AbortController();
  const promise = signInWithGooglePopup(controller.signal);
  const rejected = expect(promise).rejects.toThrow('ยกเลิก');
  listeners.get('message')?.({ origin: 'https://evil.example', source: popup, data: result() });
  listeners.get('message')?.({ origin: 'http://localhost:3000', source: {}, data: result() });
  channel.onmessage?.({ data: { ...result(), attempt: 'other' } });
  expect(apiFetch).not.toHaveBeenCalled();
  controller.abort();
  await rejected;
});

it('popup ถูกบล็อกต้องแจ้งผู้ใช้ โดยไม่เปลี่ยนไปล็อกอินเต็มหน้า', async () => {
  open.mockReturnValue(null);
  await expect(signInWithGooglePopup(new AbortController().signal)).rejects.toThrow('อนุญาตป๊อปอัป');
  expect(oauth).not.toHaveBeenCalled();
});

it('นักศึกษาไม่ผ่านและล้าง session ก่อนแสดงข้อผิดพลาด', async () => {
  apiFetch.mockResolvedValue({ role: 'student' });
  const promise = signInWithGooglePopup(new AbortController().signal);
  const rejected = expect(promise).rejects.toThrow('นักศึกษา');
  channel.onmessage?.({ data: result() });
  await rejected;
  expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
});

it('Google ปฏิเสธไม่เรียก API และเปิดให้ลองใหม่', async () => {
  const promise = signInWithGooglePopup(new AbortController().signal);
  const rejected = expect(promise).rejects.toThrow('เลือกบัญชีอีกครั้ง');
  channel.onmessage?.({ data: { ...result(), error: 'oauth' } });
  await rejected;
  expect(apiFetch).not.toHaveBeenCalled();
});

it('หมดเวลาแล้วปิด popup และล้าง listener', async () => {
  const promise = signInWithGooglePopup(new AbortController().signal);
  const rejected = expect(promise).rejects.toThrow('หมดเวลา');
  await vi.advanceTimersByTimeAsync(300_000);
  await rejected;
  expect(listeners.size).toBe(0);
  expect(popup.close).toHaveBeenCalled();
});

it('จอเล็กหน้าต่างไม่ล้นจอ และจอที่สองเปิดอยู่จอเดียวกับเว็บ', () => {
  Object.assign(window, { screen: { availWidth: 400, availHeight: 600 }, screenX: 1440, screenY: 100, outerWidth: 1000, outerHeight: 800 });
  void signInWithGooglePopup(new AbortController().signal).catch(() => {});
  expect(open.mock.calls[0][2]).toContain('width=400,height=600,left=1740,top=200');
  Object.assign(window, { screenX: -900, screenY: -500 });
  void signInWithGooglePopup(new AbortController().signal).catch(() => {});
  expect(open.mock.calls[1][2]).toContain('left=0,top=0');
});

it('เบราว์เซอร์ไม่ให้ปรับขนาดหน้าต่าง และไม่มีช่องคุยข้ามหน้าต่าง ก็ยังเข้าได้', async () => {
  popup.resizeTo.mockImplementation(() => { throw new Error('ไม่อนุญาต'); });
  vi.stubGlobal('BroadcastChannel', undefined);
  const promise = signInWithGooglePopup(new AbortController().signal);
  listeners.get('message')?.({ origin: 'http://localhost:3000', source: popup, data: result() });
  await expect(promise).resolves.toMatchObject({ role: 'teacher' });
});

it('คำตอบซ้ำสองทางตรวจสิทธิ์ครั้งเดียว ข้อความแปลก ๆ ไม่สนใจ', async () => {
  const promise = signInWithGooglePopup(new AbortController().signal);
  for (const data of [null, 'ok', { ...result(), type: 'อื่น' }]) channel.onmessage?.({ data });
  expect(apiFetch).not.toHaveBeenCalled();
  channel.onmessage?.({ data: result() });
  listeners.get('message')?.({ origin: 'http://localhost:3000', source: popup, data: result() });
  await promise;
  channel.onmessage?.({ data: result() });
  expect(apiFetch).toHaveBeenCalledTimes(1);
});

it('รหัสรอบนี้เก็บในคุกกี้แค่ระหว่างเข้าสู่ระบบ เว็บจริงส่งผ่าน https เท่านั้น', async () => {
  const promise = signInWithGooglePopup(new AbortController().signal);
  expect(document.cookie).toBe(`classping-oauth-popup=${attempt}; Path=/auth; Max-Age=600; SameSite=Lax`);
  channel.onmessage?.({ data: result() });
  await promise;
  expect(document.cookie).toBe('classping-oauth-popup=; Path=/auth; Max-Age=0; SameSite=Lax');
  window.location.protocol = 'https:';
  void signInWithGooglePopup(new AbortController().signal).catch(() => {});
  expect(document.cookie).toMatch(/; Secure$/);
});

it('เลือกได้เฉพาะบัญชีมหาวิทยาลัย และขอเลือกบัญชีทุกครั้ง', () => {
  void signInWithGooglePopup(new AbortController().signal).catch(() => {});
  expect(oauth).toHaveBeenCalledWith({ provider: 'google', options: {
    redirectTo: 'http://localhost:3000/auth/callback', skipBrowserRedirect: true, queryParams: { hd: 'dpu.ac.th', prompt: 'select_account' },
  } });
});

it('ขอลิงก์ Google ไม่ได้บอกให้ลองใหม่และปิดหน้าต่าง', async () => {
  oauth.mockResolvedValueOnce({ data: { url: null }, error: null });
  await expect(signInWithGooglePopup(new AbortController().signal)).rejects.toThrow('เข้าสู่ระบบไม่สำเร็จ');
  oauth.mockRejectedValueOnce(new Error('ต่อเน็ตไม่ได้'));
  await expect(signInWithGooglePopup(new AbortController().signal)).rejects.toThrow('ต่อเน็ตไม่ได้');
  expect(popup.close).toHaveBeenCalledTimes(2);
  expect(popup.location.replace).not.toHaveBeenCalled();
});

it('ยกเลิกก่อนได้ลิงก์ ไม่พาหน้าต่างที่ปิดไปแล้วไปไหน ยกเลิกตั้งแต่แรกไม่เปิดหน้าต่าง', async () => {
  const controller = new AbortController();
  const promise = signInWithGooglePopup(controller.signal);
  controller.abort();
  await expect(promise).rejects.toThrow('ยกเลิก');
  await vi.advanceTimersByTimeAsync(0);
  expect(popup.location.replace).not.toHaveBeenCalled();
  open.mockClear();
  await expect(signInWithGooglePopup(controller.signal)).rejects.toThrow('ยกเลิก');
  expect(open).not.toHaveBeenCalled();
});

it('ยกเลิกระหว่างตรวจสิทธิ์ ไม่กลายเป็นเข้าสำเร็จ', async () => {
  const controller = new AbortController();
  let answer: (me: unknown) => void = () => {};
  apiFetch.mockReturnValue(new Promise((done) => { answer = done; }));
  const promise = signInWithGooglePopup(controller.signal);
  channel.onmessage?.({ data: result() });
  controller.abort();
  answer({ role: 'teacher' });
  await expect(promise).rejects.toThrow('ยกเลิก');
});
