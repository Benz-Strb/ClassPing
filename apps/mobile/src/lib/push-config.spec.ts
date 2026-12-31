import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { getConfig } from 'expo/config';
import { afterEach, expect, it, vi } from 'vitest';

// ค่าพวกนี้หายไปแอปยังเปิดได้ปกติ แค่แจ้งเตือนไม่เด้งโดยไม่มีอะไรบอก
const root = resolve(__dirname, '../..');
const config = () => getConfig(root).exp;

afterEach(() => vi.unstubAllEnvs());

it('มีรหัสโปรเจกต์ Expo ไว้ขอรหัสเครื่อง', () => {
  expect(config().extra?.eas?.projectId).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
});

it('ใส่ส่วนแจ้งเตือนไว้ในแอป ใช้ช่องเดียวกับที่เซิร์ฟเวอร์ส่ง และมีรูปไอคอนจริง', () => {
  const plugin = config().plugins?.find(item => item[0] === 'expo-notifications');
  const options = plugin?.[1] as { icon: string; defaultChannel: string } | undefined;
  expect(options).toMatchObject({ defaultChannel: 'default', icon: expect.any(String) });
  expect(existsSync(resolve(root, options!.icon))).toBe(true);
});

it('ตอนสร้างแอป ใช้ไฟล์ Firebase ที่เก็บไว้ในเว็บ Expo', () => {
  vi.stubEnv('GOOGLE_SERVICES_JSON', '/secret/google-services.json');
  expect(config().android?.googleServicesFile).toBe('/secret/google-services.json');
});
