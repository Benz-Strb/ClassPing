import { beforeEach, expect, it, vi } from 'vitest';
import { endSession, onSessionEnded, savedSession } from './session';

const { signOut, getSession, getItem, removeItem } = vi.hoisted(() => ({ signOut: vi.fn(), getSession: vi.fn(), getItem: vi.fn(), removeItem: vi.fn() }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem, removeItem } }));
vi.mock('./supabase', () => ({ AUTH_STORAGE_KEY: 'sb-test-auth-token', supabase: { auth: { signOut, getSession } } }));

beforeEach(() => { signOut.mockReset().mockResolvedValue({ error: null }); removeItem.mockReset().mockResolvedValue(undefined); });

it('ออกเฉพาะเครื่องนี้ ไม่ทำให้เว็บหรือเครื่องอื่นหลุด', async () => {
  const ended = vi.fn();
  onSessionEnded(ended);
  await endSession('หมดเวลา');
  expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  expect(removeItem).not.toHaveBeenCalled();
  expect(ended).toHaveBeenCalledExactlyOnceWith('หมดเวลา');
});

it.each([
  ['ตอบกลับเป็น error', () => signOut.mockResolvedValue({ error: new Error('offline') })],
  ['ต่อไม่ได้', () => signOut.mockRejectedValue(new Error('offline'))],
])('ออกจากระบบตอนไม่มีเน็ตได้: %s', async (_name, arrange) => {
  arrange();
  const ended = vi.fn();
  onSessionEnded(ended);
  await endSession();
  expect(removeItem).toHaveBeenCalledWith('sb-test-auth-token');
  expect(ended).toHaveBeenCalledWith(null);
});

it('เลิกฟังแล้วไม่ถูกเรียก', async () => {
  const ended = vi.fn();
  onSessionEnded(ended)();
  await endSession();
  expect(ended).not.toHaveBeenCalled();
});

const offline = { data: { session: null }, error: Object.assign(new Error('x'), { name: 'AuthRetryableFetchError' }) };
const stored = { access_token: 'old', refresh_token: 'r', user: { id: 'u1' } };

it('เปิดแอปตอนไม่มีเน็ตและ token หมดอายุ ยังเป็นคนเดิม ไม่เด้งไปหน้าเข้าสู่ระบบ', async () => {
  getSession.mockResolvedValue(offline);
  getItem.mockResolvedValue(JSON.stringify(stored));
  expect(await savedSession()).toEqual(stored);
  expect(getItem).toHaveBeenCalledWith('sb-test-auth-token');
});

it.each([
  ['ยังไม่เคยเข้าสู่ระบบ', { data: { session: null }, error: null }, null],
  ['เซิร์ฟเวอร์ไม่รับ token แล้ว', { data: { session: null }, error: Object.assign(new Error('x'), { name: 'AuthApiError' }) }, JSON.stringify(stored)],
  ['ไม่มีเน็ตและไม่มีของที่เก็บไว้', offline, null],
  ['ของที่เก็บไว้เสีย', offline, '{'],
  ['ของที่เก็บไว้ไม่มีผู้ใช้', offline, '{}'],
])('ต้องเข้าสู่ระบบใหม่: %s', async (_name, reply, saved) => {
  getSession.mockResolvedValue(reply);
  getItem.mockResolvedValue(saved);
  expect(await savedSession()).toBeNull();
});

it('อ่านเครื่องไม่ได้ก็ไม่ค้าง ไปหน้าเข้าสู่ระบบ', async () => {
  getSession.mockRejectedValue(new Error('storage'));
  expect(await savedSession()).toBeNull();
});
