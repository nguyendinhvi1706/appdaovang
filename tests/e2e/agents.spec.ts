import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { readFileSync } from 'fs';
import { API, AUTH } from './env';
import { sane, settle, watch } from './open';

test.describe.configure({ mode: 'serial' }); // có bài tắt agent

const last = async (request: APIRequestContext) => (await (await request.get(`${API}/api/health`)).json()).agent.cuoi;
const runs = (page: Page) => page.getByRole('region', { name: 'Các lượt chạy' });
const open = async (page: Page) => { const errors = await watch(page); await page.goto('/agents'); await expect(page.getByRole('region', { name: 'Kết luận' }).getByRole('heading')).toBeVisible(); return errors; };

test('máy chủ tự chạy lượt 21:00 và ghi lại', async ({ request }) => {
  await expect.poll(async () => (await last(request))?.trangThai, { timeout: 80_000 }).toBe('XONG');
  const r = await last(request);
  expect(r.kieu).toBe('LICH');
  expect(['DAT', 'CANH_BAO']).toContain(r.ketQua);
  expect(r.giay).toBeLessThan(10);
});

test('đọc được kết luận, bấm vào cán cân thì mở đúng lý do', async ({ page }) => {
  const errors = await open(page);
  await expect(page.getByRole('heading', { name: /^Số liệu (đang nghiêng về phía|hơi nghiêng về phía|lẫn lộn)/ })).toBeVisible();
  await expect(page.getByText(/^Số liệu tới (22:45|23:00) ngày 8\/12/)).toBeVisible();
  for (const [name, reason] of [['Động lượng', /^RSI ngày \d/], ['Xu hướng', /^Phiên trước đóng ở \d/], ['Cấu trúc', /^Khung 4 giờ: /], ['Vĩ mô', /^Chỉ số đô la \d/]] as const) {
    await page.getByRole('button', { name: new RegExp(`^${name}: .*Xem lý do`) }).click();
    await expect(page.getByText(reason).first()).toBeVisible();
  }
  await page.getByRole('button', { name: 'Đây không phải tín hiệu vào lệnh' }).click();
  await expect(page.getByText(/lúc nào cũng đoán tăng thì đúng 54%/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Mức giá đáng chú ý' }).getByText('Giá lúc phân tích')).toBeVisible();
  await sane(page);
  expect(errors).toEqual([]);
});

test('bấm chạy tay, xem được nhật ký từng bước, hết ba lượt thì thôi', async ({ page }) => {
  const errors = await open(page), row = runs(page).getByRole('button'), run = page.getByRole('button', { name: 'Chạy ngay' });
  const before = await row.count();
  for (let left = 2; left >= 0; left--) {
    await run.click();
    await expect(page.getByText(left ? `Còn ${left} lượt bấm tay hôm nay.` : 'Hôm nay đã bấm đủ 3 lượt.')).toBeVisible({ timeout: 20_000 });
  }
  await expect(run).toBeDisabled();
  await expect(row).toHaveCount(before + 3);
  await row.first().click();
  const log = runs(page).getByRole('listitem').first();
  for (const text of ['Dữ liệu', 'Phân tích', 'Tin tức', 'Kiểm tra số liệu', 'Báo cáo', 'Kiểm tra báo cáo']) await expect(log.getByText(text, { exact: false }).first()).toBeVisible();
  await expect(log.getByText(/^Nến tới (22:45|23:00) ngày 8\/12/)).toBeVisible();
  await expect(log.getByText('Mọi nến đều đã đóng trước lúc phân tích.')).toBeVisible();
  await expect(log.getByText(/con số trong lời văn đều khớp với số gốc/)).toBeVisible();
  await expect(log.getByText(/^AI viết \(openai\/gpt-oss-120b\), \d+ ý kèm nguồn/)).toBeVisible();
  await expect(log.getByText(/Cả \d+ con số trong báo cáo đều có trong số liệu\./)).toBeVisible();
  await log.getByText(/^Bài AI đã nộp \(1\)$/).click();
  await expect(log.getByText('Lần 1 đạt.')).toBeVisible();
  await expect(log.getByText(/Gọi AI 2 lần, 6\.440 token\./)).toBeVisible();
  await expect(page.getByText(/Các agent đã gọi AI \d+ trên 15 lần hôm nay\./)).toBeVisible();
  await sane(page);
  expect(errors).toEqual([]);
});

test('tắt agent thì không chạy được nữa, bật lại thì chạy tiếp', async ({ page, request }) => {
  const errors = await open(page), sw = page.getByRole('switch', { name: /Cho agent chạy/ });
  await page.goto('/settings#agent');
  await sw.click();
  await expect(sw).not.toBeChecked();
  await page.goto('/agents');
  await expect(page.getByText('Đang tắt', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chạy ngay' })).toBeDisabled();
  const token = JSON.parse(readFileSync(AUTH, 'utf8')).origins[0].localStorage.find((x: any) => x.name === 'token').value;
  expect((await request.post(`${API}/api/agents/run`, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(409);
  await page.goto('/settings#agent');
  await expect(sw).not.toBeChecked();
  await sw.click();
  await expect(sw).toBeChecked();
  await page.goto('/agents');
  await expect(page.getByText(/^Lượt kế tiếp 13:30 thứ tư, 9\/12/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('máy chủ lỗi: chưa có gì thì cho tải lại, có rồi thì giữ kết quả cũ', async ({ page }) => {
  await watch(page);
  const down = () => page.route('**/api/agents', (r) => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"Máy chủ đang bận"}' }));
  await down();
  await page.goto('/agents');
  const box = page.getByRole('region', { name: 'Kết luận' });
  await expect(box.getByText('Chưa tải được: Máy chủ đang bận')).toBeVisible();
  await sane(page);
  await page.unroute('**/api/agents');
  // Mất mạng: trình duyệt báo bằng tiếng Anh, app phải nói lại cho dễ hiểu
  await page.route('**/api/agents', (r) => r.abort());
  await box.getByRole('button', { name: 'Tải lại' }).click();
  await expect(box.getByText('Chưa tải được: Không nối được máy chủ, kiểm tra mạng rồi thử lại')).toBeVisible();
  await page.unroute('**/api/agents');
  await box.getByRole('button', { name: 'Tải lại' }).click();
  await expect(page.getByRole('heading', { name: /^Số liệu / })).toBeVisible();
  await settle(page);
  await down();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('Mất kết nối máy chủ, đang hiện kết quả đã tải trước đó.')).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Số liệu / })).toBeVisible();
});
