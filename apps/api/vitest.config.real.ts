import { defineConfig } from 'vitest/config';

// ทดสอบกับฐานข้อมูลจริงตาม .env รันเองด้วย npm run test:real เท่านั้น
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/real-db/*.real.ts'],
    globalSetup: ['test/real-db/sweep.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    maxWorkers: 4,
  },
});
