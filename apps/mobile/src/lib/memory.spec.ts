import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiFetch, apiGet } from './api';
import { expireResponses, forgetAll, recall, watch } from './memory';

vi.mock('expo-constants', () => ({ default: { expoConfig: { hostUri: 'localhost:8081' } } }));
vi.mock('./supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }));

const reply = (data: unknown) => ({ ok: true, status: 200, json: async () => ({ data }) });
const fetchMock = vi.fn();
beforeEach(() => { vi.useFakeTimers(); forgetAll(); fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('ไม่เรียกซ้ำใน 30 วินาที แล้วค่อยโหลดใหม่', async () => {
  fetchMock.mockResolvedValueOnce(reply(1)).mockResolvedValueOnce(reply(2));
  expect(await apiGet('/me/studies')).toBe(1);
  expect(await apiGet('/me/studies')).toBe(1);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(31_000);
  expect(recall('/me/studies')).toBe(1);
  expect(await apiGet('/me/studies')).toBe(2);
});

it('คำขอเดียวกันพร้อมกันยิงครั้งเดียว', async () => {
  fetchMock.mockResolvedValue(reply([]));
  await Promise.all([apiGet('/me/studies'), apiGet('/me/studies')]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('สั่งโหลดใหม่เฉพาะอันเดียว อันอื่นยังใช้ของเดิม และทุกหน้าที่ใช้อันนั้นได้ค่าใหม่', async () => {
  fetchMock.mockResolvedValueOnce(reply(1)).mockResolvedValueOnce(reply('a')).mockResolvedValueOnce(reply(2));
  await apiGet('/me/reports/attendance');
  await apiGet('/me/studies');
  const shown = vi.fn();
  const stop = watch('/me/reports/attendance', shown);
  expireResponses('/me/reports/attendance');
  await apiGet('/me/studies');
  await apiGet('/me/reports/attendance');
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(shown.mock.calls).toEqual([[2]]);
  stop();
  fetchMock.mockResolvedValueOnce(reply(3));
  expireResponses('/me/reports/attendance');
  await apiGet('/me/reports/attendance');
  expect(shown).toHaveBeenCalledTimes(1);
});

it('แก้ข้อมูลหรือดึงลงเองแล้วโหลดใหม่ แต่ยังมีของเดิมให้แสดง', async () => {
  fetchMock.mockResolvedValue(reply('old'));
  await apiGet('/leave-requests/mine');
  await apiFetch('/leave-requests', { method: 'POST' });
  expect(recall('/leave-requests/mine')).toBe('old');
  await apiGet('/leave-requests/mine');
  expireResponses();
  await apiGet('/leave-requests/mine');
  expect(fetchMock).toHaveBeenCalledTimes(4);
});

it('โหลดใหม่ไม่ได้ ของเดิมยังอยู่ และครั้งต่อไปลองใหม่', async () => {
  fetchMock.mockResolvedValueOnce(reply('old')).mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(reply('new'));
  await apiGet('/me/studies');
  expireResponses();
  await expect(apiGet('/me/studies')).rejects.toMatchObject({ code: 'NETWORK' });
  expect(recall('/me/studies')).toBe('old');
  expect(await apiGet('/me/studies')).toBe('new');
});

it('ออกจากระบบระหว่างโหลด คำตอบของคนก่อนไม่ถูกเก็บ', async () => {
  let finish = (_: unknown) => {};
  fetchMock.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const late = apiGet('/me/studies');
  await vi.advanceTimersByTimeAsync(0);
  forgetAll();
  finish(reply('ของคนก่อน'));
  await late;
  expect(recall('/me/studies')).toBeUndefined();
});

it('ลบข้อมูลแล้วของที่ลบไม่โผล่ในหน้าอื่นระหว่างรอโหลดใหม่', async () => {
  fetchMock.mockResolvedValue(reply('ใบลา'));
  await apiGet('/leave-requests/mine');
  await apiFetch('/leave-requests/1', { method: 'delete' });
  expect(recall('/leave-requests/mine')).toBeUndefined();
});

it('ใช้ของเดิมได้ถึง 30 วินาที แสดงระหว่างโหลดได้ถึง 30 นาที', async () => {
  fetchMock.mockImplementation(async () => reply(fetchMock.mock.calls.length));
  await apiGet('/me/studies');
  vi.advanceTimersByTime(29_999);
  expect(await apiGet('/me/studies')).toBe(1);
  vi.advanceTimersByTime(1);
  expect(await apiGet('/me/studies')).toBe(2);
  vi.advanceTimersByTime(30 * 60_000);
  expect(recall('/me/studies')).toBe(2);
  vi.advanceTimersByTime(1);
  expect(recall('/me/studies')).toBeUndefined();
});
