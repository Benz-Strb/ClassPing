import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    coverage: {
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'json'],
      // ต่ำกว่านี้ถือว่าโค้ดใหม่ไม่มีเทสต์ ส่วนที่เหลือมีเทสต์ API ครอบอยู่
      thresholds: { lines: 90, branches: 88, functions: 82 },
    },
  },
});
