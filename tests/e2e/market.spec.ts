import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { API } from './env';
import { sane, settle, watch } from './open';

test.describe.configure({ mode: 'serial' }); // có bài tắt cả kho nến

const health = async (request: APIRequestContext) => (await (await request.get(`${API}/api/health`)).json()).data;
const chart = (page: Page) => page.getByRole('group', { name: /^Biểu đồ vàng khung/ });
const chip = (page: Page, name: string) => page.getByRole('group', { name: 'Chỉ báo' }).getByRole('button', { name });

test('máy chủ tự nạp lịch sử rồi ghi nối tới phiên vừa đóng', async ({ request }) => {
  await expect.poll(async () => (await health(request)).ghiToi, { timeout: 80_000 }).toBe('2026-12-07');
  const h = await health(request);
  expect(h.kho).toBe('XONG');
  expect(h.noi.n).toBeGreaterThan(1000);
  expect(h.noi.median).toBeLessThan(0.01);
});

test('đổi khung giờ, bật tắt chỉ báo, lần sau mở lại vẫn nhớ', async ({ page }) => {
  const errors = await watch(page);
  await page.goto('/market');
  await expect(chart(page)).toHaveAccessibleName(/khung H1/);
  await expect(page.getByText(/^EMA 20 \d/)).toBeVisible();
  await expect(page.getByText('MACD 12 26 9')).toHaveCount(0);

  for (const name of ['MACD', 'ATR', 'Bollinger']) await chip(page, name).click();
  await chip(page, 'EMA').click();
  await expect(page.getByText('MACD 12 26 9')).toBeVisible();
  await expect(page.getByText('ATR 14', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/^Bollinger \d/)).toBeVisible();
  await expect(page.getByText(/^EMA 20 \d/)).toHaveCount(0);
  await sane(page);

  for (const tf of ['M5', 'M15', 'M30', 'H4', 'D1']) {
    await page.getByRole('radio', { name: tf, exact: true }).click();
    await expect(chart(page)).toHaveAccessibleName(new RegExp(`khung ${tf},`));
  }
  await page.reload();
  await expect(chart(page)).toHaveAccessibleName(/khung D1/);
  await expect(chip(page, 'MACD')).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(page, 'EMA')).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('hiện nguồn, giờ cập nhật và số nến đang có trong kho', async ({ page }) => {
  await watch(page);
  await page.goto('/market');
  const data = page.getByRole('region', { name: 'Dữ liệu', exact: true });
  await expect(data.getByText('Twelve Data, đúng giờ')).toBeVisible();
  await expect(data.getByText('Swissquote')).toBeVisible();
  await expect(data.getByText(/^khớp với nến, 0,/)).toBeVisible();
  await expect(data.getByText(/^từ \d\d\/\d{4}, ghi lúc \d\d:\d\d ngày/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Chỉ báo theo khung giờ' }).getByRole('row')).toHaveCount(6);
  await sane(page);
});

test('kéo biểu đồ về quá khứ thì nối thêm nến cũ', async ({ page }) => {
  const errors = await watch(page), older: string[] = [];
  page.on('request', (r) => { if (r.url().includes('before=')) older.push(r.url()); });
  await page.goto('/market');
  await expect(chart(page)).toBeVisible();
  await settle(page);
  const box = (await chart(page).boundingBox())!, y = box.y + 150;
  for (let i = 0; i < 40 && older.length < 2; i++) {
    await page.mouse.move(box.x + 30, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 300, y, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  }
  expect(new Set(older).size).toBeGreaterThanOrEqual(2);
  await sane(page);
  expect(errors).toEqual([]);
});

test('backtest vàng đọc toàn bộ kho, danh sách dài thì chỉ hiện 300 lệnh cuối', async ({ page }) => {
  const errors = await watch(page);
  await page.goto('/backtest');
  await settle(page);
  await page.getByLabel('Khung').selectOption('15m');
  await page.getByLabel('Độ sâu dữ liệu').selectOption({ label: 'Toàn bộ kho, từ 05/2012' });
  await page.getByRole('button', { name: 'Chạy backtest' }).click();
  await expect(page.getByText(/^\d\d\.\d{3} nến M15, từ .+, đọc từ kho\.$/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/^300 lệnh gần nhất trong \d/)).toBeVisible();
  await page.getByLabel(/^Mã/).selectOption('EURUSD');
  await expect(page.getByLabel('Độ sâu dữ liệu')).toHaveValue('50000'); // mã khác không có trong kho
  await expect(page.getByRole('option', { name: /Toàn bộ kho/ })).toHaveCount(0);
  await sane(page);
  expect(errors).toEqual([]);
});

test('tắt kho nến thì app chạy như trước, bật lại là có ngay', async ({ page, request }) => {
  const errors = await watch(page);
  await page.goto('/settings#nguon');
  const sw = page.getByRole('switch', { name: /Dùng kho nến/ });
  await expect(sw).toBeChecked();
  await sw.click();
  await expect(sw).not.toBeChecked();
  await expect(page.getByText(/^Đang tắt\./)).toBeVisible();
  expect((await health(request)).kho).toBe('TAT');
  await page.goto('/market');
  await expect(page.getByText('Kho nến đang tắt. App lấy 500 nến thẳng từ nguồn.')).toBeVisible();
  await expect(chart(page)).toBeVisible();
  await expect(page.getByText(/^Đang hiện 500 nến lấy thẳng từ nguồn giá/)).toBeVisible();
  await page.goto('/settings#nguon');
  await sw.click();
  await expect(sw).toBeChecked();
  await page.goto('/market');
  await expect(page.getByText(/^Kéo biểu đồ sang phải để xem nến cũ hơn/)).toBeVisible();
  expect((await health(request)).kho).toBe('XONG');
  expect(errors).toEqual([]);
});

test('máy chủ lỗi thì nói rõ và cho tải lại, có số liệu rồi thì giữ số cũ', async ({ page }) => {
  await watch(page);
  const down = () => page.route('**/api/data/**', (r) => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"Máy chủ đang bận"}' }));
  await down();
  await page.goto('/market');
  const board = page.getByRole('region', { name: 'Biểu đồ' });
  const retry = page.getByRole('button', { name: 'Tải lại' });
  await expect(board.getByText('Chưa tải được: Máy chủ đang bận')).toBeVisible();
  await expect(retry).toHaveCount(4);
  await sane(page);
  await page.unroute('**/api/data/**');
  await board.getByRole('button', { name: 'Tải lại' }).click();
  await expect(chart(page)).toBeVisible();
  await page.getByRole('region', { name: 'Chỉ báo theo khung giờ' }).getByRole('button', { name: 'Tải lại' }).click();
  await page.getByRole('region', { name: 'Dữ liệu', exact: true }).getByRole('button', { name: 'Tải lại' }).click();
  await expect(retry).toHaveCount(0); // hai khối Dữ liệu và Sự cố dùng chung một lần tải

  await down();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText(/^Mất kết nối máy chủ, đang hiện số liệu lúc/).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'Dữ liệu', exact: true }).getByText('Kho lịch sử')).toBeVisible();
  await expect(chart(page)).toBeVisible();
});
