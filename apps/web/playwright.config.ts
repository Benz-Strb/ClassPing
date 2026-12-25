import { defineConfig, devices } from '@playwright/test';

const web = 'http://127.0.0.1:3210';
const backend = 'http://127.0.0.1:3211';

export default defineConfig({
  testDir: './e2e',
  use: { baseURL: web, ...devices['Desktop Chrome'] },
  webServer: [
    { command: 'node e2e/backend.mjs', url: `${backend}/health` },
    {
      command: 'npm run dev -- --hostname 127.0.0.1 --port 3210',
      url: `${web}/login`,
      timeout: 120_000,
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
