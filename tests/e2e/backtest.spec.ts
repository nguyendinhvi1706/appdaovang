import { expect, test } from '@playwright/test';
import { API } from './env';
import { sane, settle, watch } from './open';

test.describe.configure({ mode: 'serial' }); // mỗi tài khoản một lượt chạy

test('backtest chạy nền, trừ phí, tải lại trang vẫn còn kết quả', async ({ page, request }) => {
  const errors = await watch(page);
  await page.goto('/backtest');
  await page.getByLabel('Khung').selectOption('15m');
  await page.getByLabel('Chiến lược').selectOption('live_smc');
  await page.getByLabel('Độ sâu dữ liệu').selectOption('5000');
  await page.getByRole('button', { name: 'Chạy backtest' }).click();
  await expect(page.getByRole('progressbar')).toBeVisible();

  // Máy chủ vẫn trả lời ngay trong lúc tính
  const slow: number[] = [];
  for (let i = 0; i < 10; i++) { const t = Date.now(); expect((await request.get(`${API}/api/health`)).ok()).toBe(true); slow.push(Date.now() - t); await page.waitForTimeout(100); }
  expect(Math.max(...slow)).toBeLessThan(1000);

  await expect(page.getByText('Phí ăn mất bao nhiêu')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Cùng mức phí với trang Kiểm định/)).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: 'Kỳ vọng mỗi lệnh' }), r = async (i: number) => Number((await row.getByRole('cell').nth(i).innerText()).replace('R', '').replace('−', '-').replace(',', '.'));
  expect(await r(2), 'sau phí phải kém hơn trước phí').toBeLessThan(await r(1));
  await sane(page);

  await page.reload();
  await expect(page.getByText('Phí ăn mất bao nhiêu')).toBeVisible();
  await expect(page.getByLabel('Chiến lược')).toHaveValue('live_smc');
  expect(errors).toEqual([]);
});

test('bấm Dừng thì dừng hẳn', async ({ page }) => {
  await watch(page);
  await page.goto('/backtest');
  await settle(page);
  await page.getByLabel('Symbol').selectOption('EURUSD'); // mã này phải tải từng trang từ nguồn nên đủ lâu để bấm dừng
  await page.getByLabel('Khung').selectOption('5m');
  await page.getByRole('button', { name: 'Chạy backtest' }).click();
  await page.getByRole('button', { name: 'Dừng' }).click();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Chạy backtest' })).toBeEnabled();
  await page.reload();
  await settle(page);
  await expect(page.getByRole('progressbar')).toHaveCount(0);
});
