import { defineConfig } from '@playwright/test';
import { createRequire } from 'module';
import { dirname, join } from 'path';
import { API, AUTH, WEB } from './env';

const root = join(__dirname, '../..'), tsx = join(dirname(createRequire(join(root, 'package.json')).resolve('tsx/package.json')), 'dist/cli.mjs');
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

/** Mở app thật trên trình duyệt thật. Cần build trước: xem README, phần Kiểm thử. */
export default defineConfig({
  testDir: __dirname,
  outputDir: join(root, 'e2e-report/files'),
  timeout: 90_000,
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: join(root, 'e2e-report/html') }]],
  use: { baseURL: WEB, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', screenshot: 'only-on-failure', trace: 'retain-on-failure', contextOptions: { reducedMotion: 'reduce' } },
  projects: [
    { name: 'dang-ky', testMatch: 'signup.setup.ts', use: phone },
    { name: 'dien-thoai', testMatch: '*.spec.ts', dependencies: ['dang-ky'], use: { ...phone, storageState: AUTH } },
    { name: 'may-tinh', testMatch: 'pages.spec.ts', dependencies: ['dang-ky'], use: { viewport: { width: 1280, height: 800 }, storageState: AUTH } },
  ],
  webServer: [
    { command: `"${process.execPath}" "${tsx}" --tsconfig "${join(root, 'apps/api/tsconfig.json')}" "${join(__dirname, 'server.ts')}"`, url: `${API}/api/health`, timeout: 90_000, stdout: 'ignore', stderr: 'pipe' },
    { command: `npx next start -p ${new URL(WEB).port}`, cwd: join(root, 'apps/web'), url: `${WEB}/login`, timeout: 90_000, stdout: 'ignore', stderr: 'pipe' },
  ],
});
