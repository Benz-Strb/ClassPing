import { expect, it, vi } from 'vitest';

const load = vi.hoisted(() => vi.fn<(path: string) => Promise<unknown>>());
vi.mock('./api', async () => {
  const { reuse } = await import('./memory');
  return { apiGet: (path: string) => reuse(path, 30_000, () => load(path)) };
});
import { recall } from './memory';
import { prepareTabs } from './prepare';

it('โหลดข้อมูลทุกแท็บ อันหนึ่งล้มอันอื่นยังได้', async () => {
  load.mockImplementation(path => path === '/me/timetable' ? Promise.reject(new Error()) : Promise.resolve(path));
  await prepareTabs();
  expect(recall('/leave-requests/mine')).toBe('/leave-requests/mine');
  expect(recall('/me/timetable')).toBeUndefined();
});
