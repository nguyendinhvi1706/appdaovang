import { expect, test } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';
import { sane, settle, watch } from './open';

// Lấy danh sách trang từ chính menu của app, nên thêm trang mới là tự được kiểm
const menu = readFileSync(join(__dirname, '../../apps/web/src/components/AppShell.tsx'), 'utf8');
const pages = [...new Set([...menu.matchAll(/href: '(\/[a-z-]+)'/g)].map((m) => m[1]))];

test('menu có đủ trang', () => { expect(pages.length).toBeGreaterThanOrEqual(19); });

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
