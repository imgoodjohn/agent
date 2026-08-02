import { test, expect } from '@playwright/test';
import { E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } from './global-setup';

test.describe('Authentication', () => {
  test('login with seeded admin credentials and redirect to inbox', async ({ page }) => {
    await page.goto('/login', { waitUntil: 'networkidle' });
    await expect(page.getByPlaceholder('邮箱')).toBeVisible();
    await page.getByPlaceholder('邮箱').fill(E2E_ADMIN_EMAIL);
    await page.getByPlaceholder('密码').fill(E2E_ADMIN_PASSWORD);
    await page.getByRole('button', { name: /登\s*录/ }).click();
    await page.waitForURL('**/inbox', { timeout: 10000 });
    await expect(page.getByText('收件箱').first()).toBeVisible();
  });
});
