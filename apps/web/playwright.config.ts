import { defineConfig, devices } from '@playwright/test';

const web = 'http://127.0.0.1:3210';
const backend = 'http://127.0.0.1:3211';
const address = '-- --hostname 127.0.0.1 --port 3210';
// บน GitHub ทดสอบเว็บที่ build แล้วเหมือนตอนใช้งานจริง ในเครื่องใช้ตัว dev จะได้ไม่ต้องรอ build
const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: ci,
  workers: ci ? 4 : undefined,
  // เครื่องของ GitHub ช้ากว่า เปิด PDF อาจเกิน 5 วินาที
  expect: { timeout: 10_000 },
  use: {
    baseURL: web, ...devices['Desktop Chrome'],
    // ไม่ต่อเน็ตข้างนอก ฟอนต์ของ Google โหลดช้าเมื่อไหร่เทสต์จะค้างตาม
    launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] },
  },
  webServer: [
    { command: 'node e2e/backend.mjs', url: `${backend}/health` },
    {
      command: ci ? `npm run build && npm run start ${address}` : `npm run dev ${address}`,
      url: `${web}/login`,
      timeout: ci ? 300_000 : 120_000,
      env: {
        CLASSPING_WEB_E2E: '1',
        NEXT_PUBLIC_SUPABASE_URL: backend,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'playwright-local-key',
        NEXT_PUBLIC_API_URL: backend,
        API_URL: backend,
      },
    },
  ],
});
