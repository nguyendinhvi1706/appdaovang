import { expect, Page, test } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { API } from './env';
import { sane, settle, watch } from './open';

/** Trang nào cũng phải nói rõ khi đang tải, khi hỏng, và khi mất mạng giữa chừng. Danh sách trang lấy từ menu nên trang mới tự được kiểm. */
const menu = readFileSync(join(__dirname, '../../apps/web/src/lib/nav.ts'), 'utf8');
const pages = [...new Set([...menu.matchAll(/href: '(\/[a-z-]+)'/g)].map((m) => m[1]))];
/** Không lấy gì từ máy chủ lúc mở: hai trang nhúng TradingView, trang Kiểm định (số nằm sẵn trong app), ô chọn của Backtest */
const STILL = ['/chart', '/calendar', '/lab', '/backtest'];
/** Vẽ một lần, không tự làm mới nên không có cảnh mất mạng giữa chừng */
const ONCE = [...STILL, '/smc', '/replay'];
const api = `${API}/api/**`, busy = '[aria-busy="true"]:visible', LOST = /Mất kết nối máy chủ|Không tải được nến mới|Chưa lấy được/;
async function show(page: Page, path: string) {
  await page.goto(path);
  if (path === '/ai') await page.getByRole('radio', { name: 'Setup lệnh' }).click(); // phần hỏi đáp không cần gì từ máy chủ mới dùng được
}

for (const path of pages) {
  test(`${path}: máy chủ chết thì báo lỗi và cho tải lại`, async ({ page }) => {
    const errors = await watch(page);
    await page.route(api, (r) => r.abort());
    await show(page, path);
    await expect(page.locator('h1, h2').first()).toBeVisible();
    if (path !== '/lab' && path !== '/backtest') await expect(page.getByRole('button', { name: 'Tải lại' }).first()).toBeVisible();
    await expect(page.locator(busy)).toHaveCount(0);
    await sane(page);
    expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
    if (STILL.includes(path)) return;
    // Có mạng lại, bấm Tải lại là dùng được
    await page.unroute(api);
    for (let i = 0; i < 6; i++) { const b = page.getByRole('button', { name: 'Tải lại' }).filter({ visible: true }).first(); if (!(await b.count()) || (path === '/dashboard' && i > 3)) break; await b.click(); await settle(page); }
    await expect(page.getByText(/^Chưa tải được: Không nối được máy chủ/).filter({ visible: true })).toHaveCount(0);
  });
  if (!STILL.includes(path)) test(`${path}: máy chủ chậm thì thấy đang tải, và nói vì sao lâu`, async ({ page }) => {
    await watch(page);
    await page.route(api, () => {}); // không trả lời
    await show(page, path);
    if (path === '/risk') { await expect(page.getByRole('heading', { name: 'Khối lượng theo mức rủi ro' })).toBeVisible(); return; } // máy tính vẫn dùng được khi chưa có giá
    await expect(page.locator(busy).first()).toBeVisible();
    if (!ONCE.includes(path)) await expect(page.getByText('Máy chủ đang khởi động, có thể mất một phút.').first()).toBeVisible({ timeout: 8000 });
    await sane(page);
  });
  if (!ONCE.includes(path)) test(`${path}: mất mạng giữa chừng thì giữ số cũ và nói là số cũ`, async ({ page }) => {
    await watch(page);
    await show(page, path);
    await settle(page);
    const before = (await page.locator('main').innerText()).length;
    await page.route(api, (r) => r.abort());
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByText(LOST).first()).toBeVisible();
    expect((await page.locator('main').innerText()).length).toBeGreaterThan(before * 0.8);
    await sane(page);
  });
}
