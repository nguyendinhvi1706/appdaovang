import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { readFileSync } from 'fs';
import { API } from './env';
import { sane, settle, watch } from './open';

test.describe.configure({ mode: 'serial' }); // có bài bấm chấm lại, tối đa ba lần một ngày

const book = async (request: APIRequestContext) => (await (await request.get(`${API}/api/health`)).json()).moHinh;
const box = (page: Page, name: string) => page.getByRole('region', { name });
const RANGE = 'Bảng điểm: đoán biên độ phiên', RULE = 'Bảng điểm: luật phá vùng phiên Mỹ';
const open = async (page: Page) => { const errors = await watch(page); await page.goto('/models'); await expect(box(page, RANGE).getByRole('table')).toBeVisible(); return errors; };
/** Sửa câu trả lời của máy chủ để dựng những tình huống hiếm */
const fake = (page: Page, edit: (o: any) => void) => page.route('**/api/models', async (r) => { const res = await r.fetch(), o = await res.json(); edit(o); await r.fulfill({ response: res, json: o }); });

test('máy chủ tự chấm ba mô hình rồi thôi', async ({ request }) => {
  await expect.poll(async () => Object.keys((await book(request)).ban).length, { timeout: 80_000 }).toBe(3);
  const b = await book(request);
  expect(b.loi).toBeNull();
  expect(b.ban['bien-do@2']).toMatch(/^(DAT|CHUA_CHAC|KEM) -?[\d.]+% x1$/);
  expect(b.ban['phien-my@1']).toMatch(/^(DAT|CHUA_CHAC|KEM) \d+ lenh -?[\d.]+R x1$/);
});

test('đọc được dự báo phiên đang chạy, chạm vào cột nào thì đọc số của phiên đó', async ({ page }) => {
  const errors = await open(page), card = box(page, 'Dự báo phiên tới');
  await expect(card.getByRole('heading', { name: /^Phiên thứ ba 8\/12 có thể đi khoảng$/ })).toBeVisible();
  await expect(card.getByText(/^\d+ ?USD$/).first()).toBeVisible();
  await expect(card.getByText(/^Đã đi \d+ USD, bằng \d+% mức đoán$/)).toBeVisible();
  await expect(card.getByText(/^Phiên này đóng cửa lúc 05:00, còn (6 giờ|5 giờ \d+ phút)\./)).toBeVisible();
  await expect(card.getByText(/^Chạy thật: bắt đầu tính từ phiên 28\/12/)).toBeVisible();
  const chart = card.getByRole('slider'), at = async (part: number) => { const b = (await chart.boundingBox())!; await page.touchscreen.tap(b.x + b.width * part, b.y + b.height / 2); };
  await chart.scrollIntoViewIfNeeded();
  await expect(chart).toHaveAttribute('aria-valuetext', /^Phiên thứ hai 7\/12: Giá đi thật \d+ USD, Mô hình \d+ USD, ADR 14 \d+ USD$/);
  await at(0.01); await expect(chart).toHaveAttribute('aria-valuenow', '1');
  const first = await chart.getAttribute('aria-valuetext');
  await expect(card.getByText(first!.split(':')[0], { exact: true })).toBeVisible();
  await chart.press('ArrowRight'); await expect(chart).toHaveAttribute('aria-valuenow', '2');
  await chart.press('End'); await expect(chart).toHaveAttribute('aria-valuenow', '30');
  await sane(page);
  expect(errors).toEqual([]);
});

test('bảng điểm: đổi thước đo, xem các phép dò, tải được CSV', async ({ page }) => {
  const errors = await open(page), a = box(page, RANGE), b = box(page, RULE);
  await expect(a.getByRole('row')).toHaveCount(4); // đầu bảng, ADR 14, bản 1, bản 2
  const mae = await a.getByRole('table').innerText();
  await a.getByRole('radio', { name: 'RMSE' }).click();
  await expect(a.getByText(/^RMSE: cũng là mức lệch/).last()).toBeVisible();
  expect(await a.getByRole('table').innerText()).not.toBe(mae);
  await a.getByText('Cách làm và các phép dò').first().click();
  for (const text of [/^Cắt bỏ tương lai 200 lần, câu trả lời không đổi lần nào\.$/, /^Xáo trộn thứ tự các phiên 12 lần/, /^Kết quả ở mức bình thường/]) await expect(a.getByText(text).first()).toBeVisible();
  await expect(a.getByText(/^So với bản 1 trên cùng những phiên kiểm thử: (sát|kém) hơn [\d,]+%/)).toBeVisible();
  for (const name of ['PF', 'Sụt vốn', 'Số lệnh', 'Tổng R']) { await b.getByRole('radio', { name }).click(); await expect(b.getByRole('radio', { name })).toBeChecked(); await sane(page); }
  await expect(b.getByText(/ sau [\d.]+ lệnh\. /)).toBeVisible();
  const save = async (where: typeof a, name: RegExp) => { const [d] = await Promise.all([page.waitForEvent('download'), where.getByRole('button', { name }).click()]); return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') }; };
  const f = await save(a, /Tải CSV từng phiên/), g = await save(b, /Tải CSV từng lệnh/);
  expect([f.name, g.name]).toEqual(['bien-do.csv', 'phien-my.csv']);
  expect(f.text.split('\r\n')[0]).toBe('ngay,tap,bien_do_that_pct,adr14_pct,ban_1_pct,ban_2_pct');
  expect(f.text.split('\r\n').length).toBeGreaterThan(400);
  expect(g.text.split('\r\n')[1]).toMatch(/^\d{4}-\d\d-\d\d,.*,(mua|ban),[\d.]+,/);
  expect(errors).toEqual([]);
});

test('bấm chấm lại: có tiến độ, ra đúng kết quả cũ', async ({ page, request }) => {
  const errors = await open(page), side = box(page, 'Chấm lại'), before = await book(request);
  await expect(side.getByText('Còn 3 lượt hôm nay.', { exact: false })).toBeVisible();
  await side.getByRole('button', { name: 'Chấm lại' }).click();
  await expect(side.getByRole('button', { name: 'Đang chấm' })).toBeDisabled();
  await expect(side.getByRole('progressbar')).toBeVisible();
  await expect(side.getByText('Đã chấm 2 lần, lần nào cũng ra đúng kết quả này')).toBeVisible({ timeout: 40_000 });
  await expect(side.getByText('Còn 2 lượt hôm nay.', { exact: false })).toBeVisible();
  const after = await book(request);
  expect(after.ban).toEqual(Object.fromEntries(Object.entries(before.ban).map(([k, v]) => [k, String(v).replace('x1', 'x2')])));
  await sane(page);
  expect(errors).toEqual([]);
});

test('mô hình nhìn trước tương lai thì bị giấu điểm và dự báo', async ({ page }) => {
  const errors = await watch(page);
  await fake(page, (o) => { const v = o.models[0].versions[0], { at, first, times, same, print, luck, probes } = v.score; probes[0].pass = false; probes[0].text = 'Đổi câu trả lời ở 187 trên 200 lần khi tương lai bị cắt bỏ, tức là đang nhìn trước.'; v.score = { at, first, times, same, print, luck, probes, verdict: 'BI_CHAN' }; o.next = null; o.held = 'BI_CHAN'; });
  await page.goto('/models');
  await expect(box(page, 'Dự báo phiên tới').getByText(/^Mô hình đang dùng có dấu hiệu nhìn trước tương lai nên không hiện dự báo/)).toBeVisible();
  const a = box(page, RANGE);
  await expect(a.getByText('Bị chặn')).toBeVisible();
  await expect(a.getByText(/187 trên 200 lần.*Điểm của bản này không được hiện\.$/)).toBeVisible();
  await expect(a.getByRole('row')).toHaveCount(3); // chỉ còn ADR 14 và bản 1
  await sane(page);
  expect(errors).toEqual([]);
});

test('chưa có điểm, đang chấm lần đầu, và máy chủ không kham nổi', async ({ page }) => {
  const errors = await watch(page);
  let edit = (o: any) => { o.job = { by: 'TU_DONG', startedAt: 0, part: 0.42 }; };
  await fake(page, (o) => { for (const m of o.models) for (const v of m.versions) v.score = null; o.data = o.self = null; edit(o); });
  await page.goto('/models');
  await expect(box(page, RANGE).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42');
  await expect(box(page, 'Dự báo phiên tới').getByRole('slider')).toBeVisible(); // dự báo không phải đợi bảng điểm
  edit = () => {};
  await expect(box(page, RANGE).getByText(/^Chưa có điểm\. Máy chủ tự chấm khi rảnh/)).toBeVisible({ timeout: 10_000 });
  edit = (o) => { o.error = 'Tự chấm 3 lần đều bị đứt giữa chừng, có thể vì máy chủ thiếu bộ nhớ. Bấm Chấm lại để thử lần nữa.'; o.manual.no = 'Đang quanh giờ ra lệnh phiên Mỹ.'; };
  await page.reload();
  await expect(box(page, 'Chấm lại').getByRole('alert')).toContainText('Tự chấm 3 lần đều bị đứt');
  await expect(box(page, 'Chấm lại').getByRole('button')).toBeDisabled();
  await expect(box(page, 'Chấm lại').getByText('Đang quanh giờ ra lệnh phiên Mỹ.')).toBeVisible();
  await sane(page);
  expect(errors).toEqual([]);
});

test('máy chủ lỗi thì cho tải lại, trang Biến động vẫn chạy khi mô hình hỏng', async ({ page }) => {
  await watch(page);
  const down = () => page.route('**/api/models', (r) => r.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"Máy chủ đang bận"}' }));
  await down();
  await page.goto('/models');
  await expect(box(page, 'Dự báo phiên tới').getByText('Chưa tải được: Máy chủ đang bận')).toBeVisible();
  await sane(page);
  await page.goto('/volatility');
  await expect(page.getByText('Mức biến động hiện tại')).toBeVisible();
  await expect(page.getByText(/^Mô hình đoán phiên/)).toHaveCount(0);
  await page.unroute('**/api/models');
  await page.reload();
  await expect(page.getByText(/^Mô hình đoán phiên thứ ba 8\/12 đi khoảng \d+ USD/)).toBeVisible();
  await settle(page);
  await sane(page);
  await page.getByRole('link', { name: 'Xem điểm của mô hình' }).click();
  await page.waitForURL('**/models');
});
