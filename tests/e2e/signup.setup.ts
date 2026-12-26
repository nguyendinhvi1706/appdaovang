import { expect, test } from '@playwright/test';
import { AUTH, USER } from './env';
import { watch } from './open';

test('đăng ký tài khoản đầu tiên, sau đó khoá đăng ký', async ({ page, browser }) => {
  const errors = await watch(page);
  await page.goto('/login');
  await page.getByRole('link', { name: 'Đăng ký' }).click();
  await page.getByPlaceholder('Tên của bạn').fill(USER.name);
  await page.getByPlaceholder('Email').fill(USER.email);
  await page.getByPlaceholder(/Mật khẩu/).fill(USER.password);
  await page.getByRole('button', { name: 'Đăng ký' }).click();
  await page.waitForURL('**/today');
  await page.context().storageState({ path: AUTH });
  expect(errors).toEqual([]);

  const other = await (await browser.newContext()).newPage();
  await watch(other);
  await other.goto('/login');
  await expect(other.getByRole('button', { name: 'Đăng nhập' })).toBeVisible();
  await expect(other.getByRole('link', { name: 'Đăng ký' })).toHaveCount(0);
  await other.getByPlaceholder('Email').fill(USER.email);
  await other.getByPlaceholder('Mật khẩu').fill('sai-mat-khau');
  await other.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(other.getByRole('alert').filter({ hasText: 'mật khẩu' })).toBeVisible();
});
