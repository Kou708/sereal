import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 8788);
const BASE = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, locale: 'ja-JP' };

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE,
    trace: 'off',
    screenshot: 'off',
    locale: 'ja-JP',
    // Service Worker は既定で無効（page.route による通信操作を妨げないため）。SW の試験は e2e/v2-c-*.spec.ts で allow にする
    serviceWorkers: 'block',
    // 公開URLを検証するとき、プロキシ経由の環境ではテストランナー側の HTTP リクエストもプロキシを通す
    ...(process.env.E2E_BASE_URL && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {}),
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        // 作品データ（.works/、npm run import:works で生成）をローカルの R2 に入れてから起動する。
        // ENVIRONMENT=test のときだけ、試験用ヘッダーで国を指定できる（既定は JP）
        command: `npm run works:seed && npx wrangler dev${process.env.E2E_WRANGLER_CONFIG ? ` -c ${process.env.E2E_WRANGLER_CONFIG}` : ''} --port ${PORT} --ip 127.0.0.1 --log-level warn --var ENVIRONMENT:test`,
        url: `${BASE}/api/health`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: { WRANGLER_SEND_METRICS: 'false' },
      },
  projects: [
    { name: 'chromium', use: { ...devices['Pixel 7'], ...mobile, isMobile: true, browserName: 'chromium' } },
    { name: 'webkit', use: { ...devices['iPhone 14'], ...mobile, isMobile: true, browserName: 'webkit' }, grepInvert: process.env.ALL_ENGINES ? undefined : /@chromium-only/ },
    { name: 'firefox', use: { browserName: 'firefox', ...mobile }, grepInvert: process.env.ALL_ENGINES ? undefined : /@chromium-only/ },
  ],
});
