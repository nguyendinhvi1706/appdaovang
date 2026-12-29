import { expect, Page, test } from '@playwright/test';
import { API, NOW } from './env';
import { sane, settle, watch } from './open';

const box = (page: Page, name: string) => page.getByRole('region', { name, exact: true }), now = Date.parse(NOW) / 1000, iso = (h: number) => new Date((now + h * 3600) * 1000).toISOString();
/** Sửa câu trả lời của máy chủ để dựng những tình huống hiếm */
const fake = (page: Page, path: string, edit: (o: any) => void) => page.route(`**/api${path}`, async (r) => { const res = await r.fetch(), o = await res.json(); edit(o); await r.fulfill({ response: res, json: o }); });

test('giám sát: đủ sáu chuyện, ba phanh, tắt bật được phần nhắn Telegram', async ({ page }) => {
  const errors = await watch(page);
  await expect.poll(async () => (await (await page.request.get(`${API}/api/health`)).json()).giamSat.xemLuc, { timeout: 60_000 }).toBeTruthy();
  await page.goto('/monitor');
  const main = box(page, 'Tình hình lúc này');
  for (const name of ['Dữ liệu nến', 'Nguồn giá, tin, vĩ mô', 'AI viết báo cáo', 'Lượt phân tích', 'Mô hình và luật', 'Tài khoản MT5']) await expect(main.getByText(name, { exact: true })).toBeVisible();
  await expect(main.getByText('Xem lần cuối lúc 23:00.')).toBeVisible();
  await expect(box(page, 'Phanh').getByRole('progressbar')).toHaveCount(3);
  await expect(box(page, 'Nhắn Telegram').getByText(/^Bạn chưa nối Telegram/)).toBeVisible();
  const sw = page.getByRole('switch', { name: /^Nhắn khi có sự cố/ });
  await expect(sw).toHaveAttribute('aria-checked', 'true'); await sw.click(); await expect(sw).toHaveAttribute('aria-checked', 'false'); await sw.click(); await expect(sw).toHaveAttribute('aria-checked', 'true');
  await settle(page); await sane(page);
  expect(errors).toEqual([]);
});

test('giám sát: lúc có sự cố thì nói rõ chuyện gì, từ bao giờ, đã nhắn chưa', async ({ page }) => {
  const errors = await watch(page), ev = (i: number, o: object) => ({ id: `e${i}`, area: 'ai', level: 'CANH_BAO', source: 'AI', code: 'AI_HET', text: `Sự cố số ${i}`, count: 1, firstAt: iso(-i), lastAt: iso(-i), resolvedAt: iso(-i + 0.5), sent: false, silent: false, ...o });
  await fake(page, '/monitor', (o) => {
    Object.assign(o.areas[2], { tone: 'warn', text: 'AI không viết được báo cáo: hôm nay các agent đã gọi AI đủ 15 lần. Code viết thay cho tới khi gọi lại được.' }); Object.assign(o.areas[5], { tone: 'bad', text: 'Tài khoản 5551234 (demo) đang thấp hơn đỉnh hơn 20%.' });
    o.accounts = [{ login: '5551234', demo: true, pct: 23.4, limit: 20, at: now - 60, open: true }, { login: '777', demo: true, pct: 3.1, limit: 20, at: now - 60, open: false }];
    Object.assign(o.models[1], { n: 31, stop: true, why: 'Mô hình biên độ đoán lệch hơn hẳn ADR 14 sau 31 phiên chạy thật. App đã ngừng hiện dự báo.' }); Object.assign(o.models[0], { n: 26 });
    o.events = [ev(1, { resolvedAt: null, sent: true, text: o.areas[2].text }), ...Array.from({ length: 11 }, (_, i) => ev(i + 2, {}))]; o.telegram.linked = true;
  });
  await page.goto('/monitor');
  await expect(page.getByRole('heading', { name: '2 chuyện cần xem' })).toBeVisible();
  await expect(box(page, 'Phanh').getByText('Đã ngừng', { exact: true })).toBeVisible();
  await expect(box(page, 'Phanh').getByText('Kết quả còn trong mức chấp nhận được.')).toBeVisible();
  const log = box(page, 'Sổ sự cố');
  await expect(log.getByText('22:00 ngày 8/12, chưa hết. Đã nhắn Telegram')).toBeVisible();
  await expect(log.getByRole('listitem')).toHaveCount(8); await log.getByRole('button', { name: 'Xem cả 12 sự cố' }).click(); await expect(log.getByRole('listitem')).toHaveCount(12);
  await sane(page);
  expect(errors).toEqual([]);
});

test('lịch sử: báo cáo thật mở ra được, có mốc chấm và nhật ký; tải được CSV', async ({ page }) => {
  const errors = await watch(page);
  await expect.poll(async () => (await (await page.request.get(`${API}/api/health`)).json()).agent.baoCao?.viet, { timeout: 80_000 }).toBeTruthy();
  await page.goto('/history');
  const list = box(page, 'Các báo cáo'), row = list.getByRole('button', { name: /ngày 8\/12, giá/ }).last();
  await row.click(); await expect(row).toHaveAttribute('aria-expanded', 'true');
  for (const t of ['Sau 1 phiên', 'Sau 3 phiên', 'Sau 5 phiên']) await expect(list.getByText(t, { exact: true })).toBeVisible();
  await expect(list.getByRole('heading', { name: 'Nhận định sai khi' })).toBeVisible();
  await list.getByRole('button', { name: 'Số liệu đầu vào và từng bước đã chạy' }).click();
  await expect(list.getByText(/^Nến tới/)).toBeVisible();
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Tải CSV mọi báo cáo' }).click()]);
  expect(d.suggestedFilename()).toBe('lich-su-bao-cao.csv');
  await settle(page); await sane(page);
  expect(errors).toEqual([]);
});

test('lịch sử: đủ kết quả thì hiện tỷ lệ kèm sai số và cách đoán đơn giản, đổi được mốc', async ({ page }) => {
  const errors = await watch(page), hits = (n: number, right: number, up: number, err: number) => ({ n, right, up, err }), t = (n: number) => ({ reports: n * 2, ai: n, sessions: n, leaning: n, after: { 1: hits(n, Math.round(n * 0.55), Math.round(n * 0.5), 12), 3: hits(n, Math.round(n * 0.5), Math.round(n * 0.52), 20), 5: hits(n, Math.round(n * 0.46), Math.round(n * 0.54), 27) } });
  await fake(page, '/agents/history', (o) => {
    Object.assign(o, { all: t(66), months: [{ key: '2026-12', ...t(22) }, { key: '2026-11', ...t(44) }], versions: [{ key: '7|openai/gpt-oss-120b', ...t(50) }, { key: '6|code', ...t(16) }], total: 5 });
    const base = o.rows[0]; o.rows = [['DUNG', 1, 1.24], ['SAI', -1, 0.8], ['KHONG_NGHIENG', 0, -2.1], [null, 1, null], ['THIEU_NEN', 1, null]].map(([outcome, lean, r], i) => ({ ...base, id: `x${i}`, outcome, lean, ret1: r, ret3: r, ret5: r, counted: i !== 1 }));
  });
  await page.goto('/history');
  const rate = box(page, 'Tỷ lệ đúng');
  await expect(rate.getByText('30 trên 66 phiên')).toBeVisible(); await expect(rate.getByText('Lúc nào cũng đoán tăng thì đúng 36 trên 66.')).toBeVisible(); await expect(rate.getByText('Tỷ lệ này có thể lệch khoảng 27 điểm phần trăm.')).toBeVisible();
  await rate.getByRole('radio', { name: 'Sau 1 phiên' }).click(); await expect(rate.getByText('36 trên 66 phiên')).toBeVisible();
  await expect(box(page, 'Theo tháng').getByRole('row')).toHaveCount(3); await expect(box(page, 'Theo phiên bản AI').getByText('Lời dặn 7, gpt-oss-120b')).toBeVisible();
  for (const s of ['Đúng', 'Sai', 'Không chấm', 'Đang đợi', 'Thiếu nến']) await expect(box(page, 'Các báo cáo').getByText(s, { exact: true })).toBeVisible();
  await sane(page);
  expect(errors).toEqual([]);
});

test('máy chủ lỗi hoặc chưa có gì: hai trang đều nói rõ', async ({ page }) => {
  await watch(page);
  for (const p of ['/monitor', '/agents/history']) await page.route(`**/api${p}`, (r) => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"Máy chủ đang bận"}' }));
  for (const p of ['/monitor', '/history']) { await page.goto(p); await expect(page.getByText('Chưa tải được: Máy chủ đang bận').first()).toBeVisible(); await sane(page); }
  await page.unroute('**/api/agents/history'); const none = { n: 0, right: 0, up: 0, err: null }, t = { reports: 0, ai: 0, sessions: 0, leaning: 0, after: { 1: none, 3: none, 5: none } };
  await fake(page, '/agents/history', (o) => Object.assign(o, { rows: [], more: false, total: 0, all: t, months: [], versions: [] }));
  await page.goto('/history'); await expect(page.getByText(/^Chưa có báo cáo nào\. Các agent viết/)).toBeVisible(); await expect(page.getByText('Chưa có báo cáo nào tới hạn chấm')).toBeVisible(); await sane(page);
});
