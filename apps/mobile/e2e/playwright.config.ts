import { defineConfig, devices } from '@playwright/test';

const site = 'http://127.0.0.1:3212';
// ไม่มีอะไรรันที่นี่ เทสต์ดักทุกคำขอเอง
const backend = 'http://127.0.0.1:3213';

export default defineConfig({
  testDir: '.',
  // ไม่ใช้ชื่อ .spec เพราะ vitest จะหยิบไปรันด้วย
  testMatch: '*.flow.ts',
  fullyParallel: true,
  workers: 4,
  outputDir: './test-results',
  use: { ...devices['Desktop Chrome'], baseURL: site, viewport: { width: 393, height: 1400 }, reducedMotion: 'reduce', timezoneId: 'Asia/Bangkok', actionTimeout: 8_000,
    // ใช้ Chromium ตัวอื่นในเครื่องได้ ไม่ต้องโหลดใหม่
    launchOptions: { executablePath: process.env.CHROMIUM_PATH } },
  webServer: {
    command: 'npx expo export --platform web --output-dir e2e/.site && npx expo serve e2e/.site --port 3212',
    cwd: '..',
    url: site,
    timeout: 180_000,
    env: { EXPO_PUBLIC_API_URL: `${backend}/api`, EXPO_PUBLIC_SUPABASE_URL: backend, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'local-test-key' },
  },
});
