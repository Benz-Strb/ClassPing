import { createElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, run, startClock } from '../testing/phone';

vi.mock('react-native', async () => (await import('../testing/phone')).reactNative());
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { setItem: async () => {} } }));
const { pageGutter, themed, themes, useTheme, FixedScheme } = await import('./theme');
const { setScheme } = await import('../lib/preferences');

beforeEach(() => { startClock(); run(() => setScheme('light')); });

it('เปลี่ยนโหมดแล้วสีเปลี่ยนทั้งชุด หน้าที่ล็อกสีไว้ไม่เปลี่ยนตาม', async () => {
  const page = await mount(useTheme, undefined);
  expect(page.out.current).toBe(themes.light);
  run(() => setScheme('dark'));
  expect(page.out.current).toBe(themes.dark);
  const fixed = await mount(useTheme, undefined, screen => createElement(FixedScheme.Provider, { value: 'light' }, screen));
  expect(fixed.out.current).toBe(themes.light);
});

it('สไตล์สร้างครั้งเดียวต่อโหมด', async () => {
  const make = vi.fn((theme: (typeof themes)['light']) => ({ color: theme.colors.ink }));
  const page = await mount(themed(make), undefined);
  const light = page.out.current;
  run(() => setScheme('dark'));
  expect(page.out.current).toEqual({ color: themes.dark.colors.ink });
  run(() => setScheme('light'));
  expect(page.out.current).toBe(light);
  expect(make).toHaveBeenCalledTimes(2);
});

// ความต่างของความสว่างระหว่างตัวหนังสือกับพื้น ตามเกณฑ์ WCAG
const light = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255)
  .map(part => part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)
  .reduce((sum, part, index) => sum + part * [0.2126, 0.7152, 0.0722][index], 0);
const contrast = (a: string, b: string) => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y); return (high + 0.05) / (low + 0.05); };

it.each(Object.entries(themes))('ตัวหนังสือโหมด %s อ่านออกบนพื้นที่มันอยู่', (_name, { colors, workspace }) => {
  const pairs = [
    [colors.ink, colors.background], [colors.ink, colors.surface], [colors.muted, colors.background], [colors.muted, colors.surface],
    [colors.action, colors.surface], [colors.onSelected, colors.selected], [colors.danger, colors.dangerBg],
    [colors.success, colors.successBg], [colors.warning, colors.warningBg], [workspace.onBand, workspace.band], [colors.ink, workspace.selectedStrong],
  ];
  for (const [text, behind] of pairs) expect(contrast(text, behind), `${text} บน ${behind}`).toBeGreaterThanOrEqual(4.5);
});

it('ขอบข้างของหน้าตามขนาดจอ', () => {
  expect([320, 359, 360, 430, 767, 768, 1024].map(pageGutter)).toEqual([14, 14, 18, 18, 18, 32, 32]);
});
