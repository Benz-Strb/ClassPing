import { beforeEach, expect, it, vi } from 'vitest';
import { endSession, onSessionEnded } from './session';

const { signOut, removeItem } = vi.hoisted(() => ({ signOut: vi.fn(), removeItem: vi.fn() }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { removeItem } }));
vi.mock('./supabase', () => ({ AUTH_STORAGE_KEY: 'sb-test-auth-token', supabase: { auth: { signOut } } }));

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
