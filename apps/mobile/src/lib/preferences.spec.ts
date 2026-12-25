import { beforeEach, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({ getItem: vi.fn(), setItem: vi.fn(async () => {}) }));
const setColorScheme = vi.hoisted(() => vi.fn());
vi.mock('@react-native-async-storage/async-storage', () => ({ default: storage }));
vi.mock('react-native', () => ({ Appearance: { setColorScheme }, Platform: { OS: 'ios' } }));

beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); });

it('จำภาษาและโหมดที่เลือกไว้', async () => {
  storage.getItem.mockResolvedValue(JSON.stringify({ lang: 'zh', scheme: 'dark' }));
  const { loadPreferences, setLang, setScheme } = await import('./preferences');
  await loadPreferences();
  expect(setColorScheme).toHaveBeenLastCalledWith('dark');
  setLang('zh');
  setScheme('dark');
  expect(storage.setItem).not.toHaveBeenCalled();
  setLang('en');
  expect(storage.setItem).toHaveBeenLastCalledWith('classping-preferences', JSON.stringify({ lang: 'en', scheme: 'dark' }));
});

it.each([[null], ['{พัง'], [JSON.stringify({ lang: 'fr', scheme: 'blue' })]])('ค่าที่เก็บไว้ใช้ไม่ได้ เริ่มด้วยไทยและโหมดสว่าง %s', async (saved) => {
  storage.getItem.mockResolvedValue(saved);
  const { loadPreferences, setScheme } = await import('./preferences');
  await loadPreferences();
  expect(setColorScheme).toHaveBeenLastCalledWith('light');
  setScheme('dark');
  expect(storage.setItem).toHaveBeenLastCalledWith('classping-preferences', JSON.stringify({ lang: 'th', scheme: 'dark' }));
});
