import { test, expect } from '@playwright/test';
import { login } from './helpers';

test.describe('Inbox', () => {
  test.beforeEach(async ({ page }) => await login(page));

  test('loads inbox and shows seeded conversation', async ({ page }) => {
    await expect(page.getByText('收件箱').first()).toBeVisible();
    await expect(page.getByText('E2E Customer')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Hello, I want/).first()).toBeVisible({ timeout: 10000 });
  });

  test('select a conversation and open chat panel', async ({ page }) => {
    await page.getByText('E2E Customer').first().click();
    await expect(page.getByText(/Hello, I want/).first()).toBeVisible();
  });
});
