import { expect, Page } from '@playwright/test';
import { API, NOW, WEB } from './env';

/** Mở trang với đồng hồ cố định và chặn mọi trang ngoài. Trả về danh sách lỗi trang gặp phải, còn được thêm vào khi trang chạy tiếp. */
export async function watch(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`lỗi code: ${e.message.slice(0, 200)}`));
  page.on('console', (m) => {
    const from = m.location().url;
    if (m.type() === 'error' && (!from || from.startsWith(WEB) || from.startsWith(API))) errors.push(`console: ${m.text().slice(0, 200)}`);
  });
  await page.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  await page.clock.setFixedTime(new Date(NOW));
  return errors;
}

/** Chờ trang yên: hết gọi máy chủ và chữ không còn đổi */
export async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  let old = '';
  for (let i = 0; i < 20; i++) {
    const now = await page.evaluate(() => document.body.innerText);
    if (now === old && now.trim().length > 20) return;
    old = now;
    await page.waitForTimeout(250);
  }
}

/** Không tràn ngang và không có chữ rác của máy tính lọt ra màn hình */
export async function sane(page: Page) {
  const wide = await page.evaluate(() => {
    const w = document.documentElement.clientWidth, name = (e?: Element) => `<${e?.tagName.toLowerCase()} class="${e?.getAttribute('class')}"> ${e?.textContent?.trim().slice(0, 40)}`;
    // Nội dung nằm trong <main>, mà <main> tự cuộn, nên phải đo cả hai
    for (const box of [document.documentElement, document.querySelector('main')]) {
      if (!box || box.scrollWidth <= box.clientWidth) continue;
      const edge = box.getBoundingClientRect().left + box.clientWidth, out = [...box.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > edge + 1).pop();
      return `rộng ${box.scrollWidth}/${box.clientWidth}, do ${name(out)}`;
    }
    // Nút hay ô nhập bị cắt mất một phần, trừ khi nằm trong khung cố ý cho cuộn ngang
    const scrolls = (e: Element | null): boolean => !!e && e.tagName !== 'MAIN' && (/auto|scroll/.test(getComputedStyle(e).overflowX) || scrolls(e.parentElement));
    const cut = [...document.querySelectorAll('button, a, input, select, textarea')].find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.right > w + 1 || r.left < -1) && !scrolls(e.parentElement); });
    if (cut) return `bị cắt: ${name(cut)}`;
    // Nút lòi ra khỏi khung chứa nó, tức là đang đè lên phần bên cạnh. Bỏ qua những thứ cố ý nằm chồng lên trang.
    const floats = (e: Element | null): boolean => !!e && e.tagName !== 'MAIN' && (/absolute|fixed|sticky/.test(getComputedStyle(e).position) || floats(e.parentElement));
    const over = [...document.querySelectorAll('main button, main a, main input, main select, main textarea')].find((e) => {
      const r = e.getBoundingClientRect(), box = e.closest('section, .card, li, form, header') ?? e.parentElement!, b = box.getBoundingClientRect();
      return box !== e && r.width > 0 && b.width > 0 && r.right > b.right + 1 && !scrolls(e.parentElement) && !floats(e);
    });
    return over ? `lòi ra khỏi khung: ${name(over)}` : null;
  });
  expect(wide, 'trang bị tràn ngang').toBeNull();
  const text = await page.evaluate(() => document.body.innerText);
  expect(text.match(/.{0,30}(\bundefined\b|\bNaN\b|\bInfinity\b|\[object Object\]|Invalid Date).{0,30}/)?.[0] ?? null, 'có chữ rác trên màn hình').toBeNull();
}
