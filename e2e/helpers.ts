import { Page } from '@playwright/test';
import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './global-setup';

export async function login(page: Page) {
  await page.goto('/login', { waitUntil: 'networkidle' });
  await page.getByPlaceholder('邮箱').fill(E2E_ADMIN_EMAIL);
  await page.getByPlaceholder('密码').fill(E2E_ADMIN_PASSWORD);
  await page.getByRole('button', { name: /登\s*录/ }).click();
  await page.waitForURL('**/inbox', { timeout: 10000 });
}

export async function logout(page: Page) {
  await page.getByText(E2E_ADMIN_EMAIL).first().click();
  await page.getByText('退出登录').click();
  await page.waitForURL('**/login', { timeout: 10000 });
}

export async function clickSearch(page: Page) {
  await page.getByRole('button', { name: /搜\s*索/ }).first().click();
}
