import { expect, test } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { sane, settle, watch } from './open';

// Lấy danh sách trang từ chính menu của app, nên thêm trang mới là tự được kiểm
const menu = readFileSync(join(__dirname, '../../apps/web/src/lib/nav.ts'), 'utf8');
const pages = [...new Set([...menu.matchAll(/href: '(\/[a-z-]+)'/g)].map((m) => m[1]))];

/** Mọi đường dẫn từng có trong menu cũ. Rút menu còn mười khu thì các trang này vẫn phải mở được từ menu mới. */
const OLD = '/today /lab /models /accounts /bot /journal /risk /market /agents /history /monitor /ai /thesis /volatility /chart /smc /calendar /news /dashboard /backtest /replay /watchlist /community /marketplace'.split(' ');
test('menu có mười khu và đủ mọi trang cũ', () => {
  expect(menu.match(/\{ name: '/g)).toHaveLength(10);
  expect(pages.length).toBe(OLD.length + 1);
  expect([...OLD, '/settings'].filter((p) => !pages.includes(p))).toEqual([]);
});

for (const path of pages) {
  test(`trang ${path}`, async ({ page }) => {
    const errors = await watch(page);
    await page.goto(path);
    await settle(page);
    expect(page.url(), 'bị đẩy ra khỏi trang').toContain(path);
    await expect(page.locator('h1, h2').first()).toBeVisible();
    await sane(page);
    // Cuộn hết trang để phần nằm dưới cũng được vẽ
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(200);
    await sane(page);
    // Cửa sổ hẹp trên máy tính: menu vẫn còn bên trái nên phần nội dung hẹp hơn cả cỡ màn hình
    if (!page.viewportSize() || page.viewportSize()!.width > 1000) for (const width of [1200, 1024, 800]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(150);
      await sane(page);
    }
    expect(errors).toEqual([]);
  });
}
