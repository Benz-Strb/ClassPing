import { beforeEach, expect, it, vi } from 'vitest';

const load = vi.hoisted(() => vi.fn<(path: string) => Promise<unknown>>());
vi.mock('./api', async () => {
  const { reuse } = await import('./memory');
  return { apiGet: (path: string) => reuse(path, 30_000, () => load(path)) };
});
import { apiGet } from './api';
import { hasNews, waitsForCheckIn, waitsForReview } from './live';
import { forgetAll, recall } from './memory';
import type { StudentStudies } from './types';

const at = (time: string) => Date.parse(`2026-12-24T${time}:00+07:00`);
const studies = (attendance?: StudentStudies['sessions'][number]['attendance']): StudentStudies => ({
  from: '2026-12-20', to: '2026-12-30', courses: [],
  sessions: [{ id: 's1', courseId: 'c1', kind: 'class', title: null, onDate: '2026-12-24', startsAt: '2026-12-24T09:00:00+07:00', endsAt: '2026-12-24T12:00:00+07:00', roomName: null, attendance }],
});
const present = { status: 'present' as const, firstSeenAt: '2026-12-24T09:02:00+07:00' };

beforeEach(() => {
  forgetAll();
  load.mockReset();
  vi.useFakeTimers({ now: at('09:00') });
});

it.each([['08:39', false], ['08:40', true], ['11:59', true], ['12:00', false]])('เวลา %s รอผลเช็กชื่อ: %s', (time, waiting) => {
  expect(waitsForCheckIn(studies(), at(time))).toBe(waiting);
  expect(waitsForCheckIn(studies(present), at(time))).toBe(false);
});

it('กล้องยังไม่แน่ใจ อาจารย์ยังต้องตรวจ ถือว่ายังรอผล', () => {
  expect(waitsForCheckIn(studies({ status: 'pending', firstSeenAt: null }), at('09:30'))).toBe(true);
});

it('ใบลารอผลเฉพาะตอนมีใบที่รอตรวจ', () => {
  expect(waitsForReview([{ status: 'approved' }, { status: 'rejected' }])).toBe(false);
  expect(waitsForReview([{ status: 'approved' }, { status: 'pending' }])).toBe(true);
});

it('ผลเปลี่ยนแล้วบอกครั้งเดียว จากนั้นไม่ถามเซิร์ฟเวอร์อีก', async () => {
  load.mockResolvedValue(studies());
  await apiGet('/me/studies');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await hasNews('home')).toBe(false);
  expect(load).toHaveBeenCalledTimes(2);

  load.mockResolvedValue(studies(present));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await hasNews('courses')).toBe(true);
  expect(recall('/me/studies')).toEqual(studies(present));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await hasNews('home')).toBe(false);
  expect(load).toHaveBeenCalledTimes(3);
});

it('ผลเปลี่ยนแล้ว หน้าอื่นที่เพิ่งโหลดไปต้องโหลดใหม่ด้วย', async () => {
  load.mockResolvedValue(studies());
  await apiGet('/me/studies');
  await vi.advanceTimersByTimeAsync(55_000);
  await apiGet('/me/reports/attendance/c1');
  load.mockResolvedValue(studies(present));
  await vi.advanceTimersByTimeAsync(5_000);
  expect(await hasNews('home')).toBe(true);
  load.mockClear();
  await apiGet('/me/reports/attendance/c1');
  expect(load).toHaveBeenCalledOnce();
});

it('ไม่มีอะไรให้รอ หรืออยู่หน้าบัญชี ไม่ถามเซิร์ฟเวอร์', async () => {
  expect(await hasNews('home')).toBe(false);
  expect(await hasNews('leave')).toBe(false);
  expect(await hasNews('account')).toBe(false);
  expect(load).not.toHaveBeenCalled();
});

it('ถามไม่สำเร็จ รอรอบถัดไป ไม่ล้ม', async () => {
  load.mockResolvedValue([{ status: 'pending' }]);
  await apiGet('/leave-requests/mine');
  await vi.advanceTimersByTimeAsync(60_000);
  load.mockRejectedValue(new Error());
  expect(await hasNews('leave')).toBe(false);
  expect(recall('/leave-requests/mine')).toEqual([{ status: 'pending' }]);
});
