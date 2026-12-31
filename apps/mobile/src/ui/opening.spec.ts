import { existsSync, readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

vi.mock('react-native', async () => (await import('../testing/phone')).reactNative());
vi.mock('./screen', () => ({ useScreenSize: () => ({ width: 400, height: 800 }) }));
const { clockSize } = await import('./LoginClockIntro');
const { themes } = await import('./theme');

const root = new URL('../../', import.meta.url);
const { expo } = JSON.parse(readFileSync(new URL('app.json', root), 'utf8')) as { expo: { plugins: (string | [string, Record<string, unknown>])[] } };

it('รูปตอนเครื่องเปิดแอปเป็นโลโก้เรา ไม่ใช่รูปตัวอย่างของ Expo และเท่ากับนาฬิกาหน้าเข้าสู่ระบบ', () => {
  const splash = expo.plugins.find(plugin => plugin[0] === 'expo-splash-screen')?.[1] as { image: string; imageWidth: number; backgroundColor: string } | undefined;
  expect(splash).toMatchObject({ image: './assets/classping-logo.png', backgroundColor: themes.light.colors.selected });
  expect(existsSync(new URL(splash!.image, root))).toBe(true);
  // มือถือทั่วไปกว้าง 360-412 ขนาดต้องใกล้กัน และ Android ตัดรูปเป็นวงกว้าง 192
  for (const width of [360, 393, 412]) expect(Math.abs(splash!.imageWidth - clockSize(width))).toBeLessThanOrEqual(16);
  expect(splash!.imageWidth).toBeLessThanOrEqual(192);
});
