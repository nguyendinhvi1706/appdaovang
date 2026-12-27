import { expect, Page, test } from '@playwright/test';
import { API } from './env';
import { sane, watch } from './open';

const TODAY = '**/api/agents/today', region = (page: Page, name: string) => page.getByRole('region', { name, exact: true }), report = (page: Page) => region(page, 'Báo cáo');
/** Mở trang Hôm nay sau khi máy chủ đã có báo cáo. edit: sửa câu trả lời của máy chủ để dựng một tình huống. */
async function open(page: Page, edit?: (j: any) => void) {
  const errors = await watch(page);
  await expect.poll(async () => (await (await page.request.get(`${API}/api/health`)).json()).agent.baoCao?.viet, { timeout: 80_000 }).toBeTruthy();
  if (edit) await page.route(TODAY, async (r) => { const res = await r.fetch(), j = await res.json(); edit(j); await r.fulfill({ response: res, json: j }); });
  await page.goto('/today');
  return errors;
}

test('báo cáo do AI viết: đủ phần, ý nào cũng bấm được tới nguồn', async ({ page }) => {
  // Bài kiểm trang Agent chạy song song và có lúc tắt agent, nên cố định phần lịch chạy
  const errors = await open(page, (j) => Object.assign(j, { off: false, running: null, next: Date.parse('2026-12-09T06:30:00Z') / 1000 })), box = report(page);
  await expect(box.getByRole('heading', { level: 2, name: /^Số liệu (đang nghiêng về phía|hơi nghiêng về phía|lẫn lộn)/ })).toBeVisible();
  await expect(box.getByText(/^Báo cáo lúc (22:45|23:00) ngày 8\/12, giá \d/)).toBeVisible();
  await expect(box.getByText('AI viết lời, app đã soát từng con số và từng nguồn trước khi cho hiện.')).toBeVisible();
  for (const name of ['Tin và số liệu, kèm nguồn', 'Cần để ý', 'Nhận định sai khi']) await expect(box.getByRole('heading', { name })).toBeVisible();
  const links = box.getByRole('link', { name: /^Mở trang gốc/ });
  expect(await links.count()).toBeGreaterThanOrEqual(3);
  for (const a of await links.all()) { expect(await a.getAttribute('href')).toMatch(/^https:\/\//); expect(await a.getAttribute('target')).toBe('_blank'); expect(await a.getAttribute('rel')).toContain('noopener'); }
  await box.getByRole('button', { name: 'Đây không phải tín hiệu vào lệnh' }).click();
  await expect(box.getByText(/lúc nào cũng đoán tăng thì đúng 54%/)).toBeVisible();
  await expect(box.getByText('Bản kế tiếp 13:30 thứ tư, 9/12')).toBeVisible();
  await sane(page);
  expect(errors).toEqual([]);
});

test('lịch tin có tên tiếng Việt, đứng đúng bên của vạch bây giờ; tình trạng đủ sáu dòng', async ({ page }) => {
  const errors = await open(page), cal = region(page, 'Lịch tin Mỹ'), state = region(page, 'Tình trạng app');
  await expect(cal.getByText('Lạm phát CPI, so với tháng trước')).toBeVisible();
  await expect(cal.getByText('Dự báo 0.3%, kỳ trước 0.2%')).toBeVisible();
  for (const name of ['Giá', 'Kho nến', 'Vĩ mô', 'Tin tức', 'Agent', 'AI']) await expect(state.getByRole('term').filter({ hasText: new RegExp(`^${name}$`) })).toBeVisible();
  await expect(state.getByText('4 trên 5 nguồn đọc được, hỏng FXStreet')).toBeVisible();
  await expect(state.getByText(/^Đã gọi \d+ trên 15 lần hôm nay$/)).toBeVisible();
  expect(errors).toEqual([]);
  const at = (h: number) => Date.parse('2026-12-08T16:00:00Z') / 1000 + h * 3600, row = (h: number, name: string, high = true) => ({ t: at(h), name, title: name, high, forecast: null, previous: null, actual: h < 0 ? '0.4%' : null });
  await page.route(TODAY, async (r) => { const res = await r.fetch(), j = await res.json(); j.events = { stale: false, rows: [row(-2, 'Tin vừa ra'), row(3, 'Tin sắp ra'), row(26, 'Tin ngày kia', false)] }; await r.fulfill({ response: res, json: j }); });
  await page.reload();
  const lines = (await cal.locator('ol').innerText()).split('\n').map((x) => x.trim()).filter(Boolean), order = ['Hôm nay', 'Tin vừa ra', 'Ra 0.4%', 'Bây giờ 23:00', 'Ngày mai', 'Tin sắp ra', 'Thứ Năm, 10/12', 'Tin ngày kia'].map((x) => lines.findIndex((l) => l.endsWith(x)));
  expect(order.every((x) => x >= 0), lines.join(' | ')).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  await expect(cal.getByText('Tin lớn:')).toHaveCount(2);
});

test('năm báo cáo trước: mở ra xem tại chỗ', async ({ page }) => {
  const errors = await open(page, (j) => { const { id, createdAt, body: b } = j.report; j.older = Array.from({ length: 5 }, (_, i) => ({ id: i === 1 ? id : `x${i}`, createdAt, at: b.at - i * 86400, price: b.price, title: b.title, lean: [1, -1, 0, 1, -1][i], level: 'VUA', by: b.by })); });
  const box = region(page, 'Báo cáo trước'), rows = box.getByRole('button', { name: /giá \d/ });
  await expect(rows).toHaveCount(5);
  await rows.nth(1).click();
  await expect(rows.nth(1)).toHaveAttribute('aria-expanded', 'true');
  await expect(box.getByRole('heading', { name: 'Nhận định sai khi' })).toBeVisible();
  await rows.nth(1).click();
  await expect(box.getByRole('heading', { name: 'Nhận định sai khi' })).toHaveCount(0);
  await sane(page);
  expect(errors).toEqual([]);
});

test('AI hỏng: báo cáo vẫn hiện và nói rõ code viết, vì sao, thiếu gì', async ({ page }) => {
  const errors = await open(page, (j) => { Object.assign(j.report.body, { by: 'CODE', model: null, reason: 'AI đang bị giới hạn lượt gọi', missing: ['tin tức'], clash: 'Luật phiên Mỹ hôm nay chỉ cho mua. Nhận định này không làm đổi luật đó.' }); });
  const box = report(page);
  await expect(box.getByText('Code viết thay AI, vì AI đang bị giới hạn lượt gọi.')).toBeVisible();
  await expect(box.getByText('Bản này thiếu phần tin tức.')).toBeVisible();
  await expect(box.getByText('Luật phiên Mỹ hôm nay chỉ cho mua. Nhận định này không làm đổi luật đó.')).toBeVisible();
  await sane(page);
  expect(errors).toEqual([]);
});

test('chưa có báo cáo, agent tắt, không có lịch: nói rõ từng chuyện', async ({ page }) => {
  await open(page, (j) => Object.assign(j, { report: null, older: [], off: true, next: null, events: null }));
  await expect(report(page).getByText('Agent đang tắt nên chưa có báo cáo nào.')).toBeVisible();
  await expect(region(page, 'Báo cáo trước').getByText('Các báo cáo trước sẽ nằm ở đây.')).toBeVisible();
  await expect(region(page, 'Lịch tin Mỹ').getByText('Chưa tải được lịch tin. App sẽ tự thử lại.')).toBeVisible();
  await sane(page);
});

test('phần báo cáo hỏng thì lệnh phiên Mỹ vẫn dùng được, và chỉ báo lỗi một lần', async ({ page }) => {
  await watch(page);
  await page.route(TODAY, (r) => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"Máy chủ đang bận"}' }));
  await page.goto('/today');
  await expect(report(page).getByText('Chưa tải được: Máy chủ đang bận')).toBeVisible();
  await expect(page.getByText(/^Chưa tải được/)).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vốn và rủi ro' })).toBeVisible();
  await page.unroute(TODAY);
  await report(page).getByRole('button', { name: 'Tải lại' }).click();
  await expect(report(page).getByRole('heading', { name: /^Số liệu / })).toBeVisible({ timeout: 80_000 });
  // Đang xem mà mất mạng: giữ báo cáo cũ
  await page.route(TODAY, (r) => r.abort());
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText(/^Mất kết nối máy chủ, đang hiện số liệu lúc/)).toHaveCount(1);
  await expect(report(page).getByRole('heading', { name: /^Số liệu / })).toBeVisible();
});

test('điện thoại: lệnh trước, báo cáo sau. Máy tính: hai cột', async ({ page }) => {
  await open(page);
  const y = async (name: string) => (await page.getByRole('heading', { name }).first().boundingBox())!, title = /^Số liệu / as any;
  await expect(report(page).getByRole('heading', { name: title })).toBeVisible();
  const order = page.getByRole('heading', { name: /^(Lệnh đang chạy|Đặt (Buy|Sell) Stop trong MT5)$/ });
  if (await order.count()) expect((await order.boundingBox())!.y).toBeLessThan((await y(title)).y);
  for (const [a, b] of [[title, 'Lịch tin Mỹ'], ['Lịch tin Mỹ', 'Vốn và rủi ro'], ['Vốn và rủi ro', 'Báo cáo trước'], ['Báo cáo trước', 'Tình trạng app'], ['Tình trạng app', 'Luật đang dùng']]) expect((await y(a)).y).toBeLessThan((await y(b)).y);
  await page.setViewportSize({ width: 1360, height: 900 });
  await expect.poll(async () => (await y(title)).x - (await y('Lịch tin Mỹ')).x).toBeGreaterThan(300);
  expect((await y(title)).y).toBeLessThan(420);
  await sane(page);
});
