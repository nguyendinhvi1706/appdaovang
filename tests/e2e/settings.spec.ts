import { expect, Page, test } from '@playwright/test';
import { API } from './env';
import { sane, settle, watch } from './open';

const TOKEN = '123456789:AAbbCCddEEffGGhhIIjjKKllMMnnOOpp-_q';
const fake = (page: Page, path: string, edit: (o: any) => void) => page.route(`**/api${path}`, async (r) => { const res = await r.fetch(), o = await res.json(); edit(o); await r.fulfill({ response: res, json: o }); });

test('nút Thêm mở đủ mười khu, mọi trang bấm hai lần là tới', async ({ page }) => {
  const errors = await watch(page);
  await page.goto('/today');
  await settle(page);
  await page.getByRole('button', { name: 'Thêm' }).click();
  const box = page.getByRole('dialog', { name: 'Tất cả các khu' });
  await expect(box.getByRole('listitem')).toHaveCount(10);
  await expect(box.getByRole('link')).toHaveCount(25);
  await sane(page);
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await page.getByRole('button', { name: 'Thêm' }).click();
  await box.getByRole('link', { name: 'Nhật ký' }).click();
  await expect(page).toHaveURL(/\/journal$/);
  await expect(box).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Các trang trong khu Lịch sử' }).getByRole('link', { name: 'Nhật ký' })).toHaveAttribute('aria-current', 'page');
  expect(errors).toEqual([]);
});

test('điện thoại: từ danh sách vào từng mục, nút lùi quay về danh sách. Máy tính: hai cột', async ({ page }) => {
  const errors = await watch(page);
  await page.goto('/settings');
  const list = page.getByRole('navigation', { name: 'Các mục cài đặt' });
  await expect(list.getByText('Khoá đã đặt đủ, 1 nguồn tin không đọc được')).toBeVisible();
  for (const [link, inside] of [['Nguồn dữ liệu', 'Khoá Twelve Data'], ['AI', 'Model đang dùng'], ['Agent', 'Cho agent chạy'], ['Telegram', 'Nhắn khi app có sự cố'], ['Kết nối MT5', 'Tạo key kết nối'], ['Vốn và rủi ro', 'Rủi ro mỗi lệnh'], ['Bảo mật', 'Đổi mật khẩu'], ['Nhật ký lỗi', 'Lỗi và cảnh báo từ lúc khởi động']]) {
    await list.getByRole('link', { name: new RegExp(`^${link}`) }).click();
    await expect(page.getByRole('heading', { level: 2, name: link, exact: true })).toBeFocused();
    await expect(page.getByText(inside, { exact: false }).first()).toBeVisible();
    await expect(list).toBeHidden();
    await settle(page); await sane(page);
    await page.goBack();
    await expect(list).toBeVisible();
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole('heading', { level: 2, name: 'Nguồn dữ liệu' })).toBeVisible();
  await expect(list).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(errors).toEqual([]);
});

test('khoá chỉ hiện đã đặt, chưa đặt hoặc đang lỗi', async ({ page }) => {
  await watch(page);
  await fake(page, '/settings', (o) => {
    Object.assign(o.keys[0], { state: 'LOI', warn: true, note: 'Nhà cung cấp không nhận khoá này. Lấy khoá mới rồi dán lại trên Render.' });
    Object.assign(o.keys[1], { state: 'CHUA_DAT', warn: true, at: null, note: 'Chưa có khoá thì báo cáo và Luận điểm thiếu phần lợi suất.' });
  });
  await page.goto('/settings');
  await expect(page.getByText('Khoá Twelve Data đang lỗi')).toBeVisible();
  await page.getByRole('link', { name: /^Nguồn dữ liệu/ }).click();
  await expect(page.getByText('Đang lỗi', { exact: true })).toBeVisible();
  await expect(page.getByText('Chưa đặt', { exact: true })).toBeVisible();
  await sane(page);
});

test('Telegram: dán token thì lưu được, và không nơi nào trả token về', async ({ page }) => {
  const errors = await watch(page), bodies: string[] = [];
  page.on('response', async (r) => { if (r.url().startsWith(API)) bodies.push(await r.text().catch(() => '')); });
  await page.goto('/settings#telegram');
  await expect(page.getByText(/^App chưa có bot để gửi tin/)).toBeVisible();
  await page.getByLabel('Token của bot').fill('sai');
  await page.getByRole('button', { name: 'Lưu token' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Token không đúng dạng' })).toBeVisible();
  await page.getByLabel('Token của bot').fill(TOKEN);
  await page.getByRole('button', { name: 'Lưu token' }).click();
  await expect(page.getByText('Đã lưu token.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Kết nối Telegram' })).toHaveAttribute('href', /^https:\/\/t\.me\/bot_thu\?start=[0-9a-f]{32}$/);
  await page.reload(); await settle(page);
  expect(bodies.length).toBeGreaterThan(4);
  expect(bodies.filter((b) => b.includes(TOKEN) || b.includes(TOKEN.split(':')[1]) || b.includes('enc1:'))).toEqual([]);
  expect(await page.locator('body').innerHTML()).not.toContain(TOKEN);
  const sw = page.getByRole('switch', { name: /^Nhắn khi app có sự cố/ });
  await expect(sw).toBeChecked(); await sw.click(); await expect(sw).not.toBeChecked(); await sw.click(); await expect(sw).toBeChecked();
  expect(errors.filter((e) => !/400/.test(e))).toEqual([]);
});

test('MT5: tạo key ngay trong Cài đặt, key chỉ hiện một lần', async ({ page }) => {
  const errors = await watch(page);
  await page.goto('/accounts');
  await page.getByRole('link', { name: 'Kết nối MT5' }).click();
  await page.getByRole('button', { name: 'Tạo key' }).click();
  await expect(page.getByText(/^ADV-[A-Z2-7]{8}-/)).toBeVisible();
  await expect(page.getByRole('switch', { name: /^Báo khi MT5 mất kết nối/ })).toBeVisible();
  await page.getByLabel(/^Báo khi lỗ trong ngày/).fill('7,5');
  await page.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByText('Đã lưu')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/^Báo khi lỗ trong ngày/)).toHaveValue('7.5');
  await expect(page.getByText(/ADV-/)).toHaveCount(0);
  await sane(page);
  expect(errors).toEqual([]);
});

test('nhật ký lỗi: gộp dòng lặp lại, không lộ khoá', async ({ page }) => {
  await watch(page);
  await page.goto('/settings#loi');
  await expect(page.getByText('FXStreet: HTTP 403')).toBeVisible();
  const text = await page.locator('main').innerText();
  expect(text).not.toMatch(/apikey=[^*]|Bearer [^*]|@[a-z]+\.[a-z]/i);
});
