import { test, expect } from '@playwright/test';
import { login } from './helpers';

test.describe('Settings', () => {
  test.beforeEach(async ({ page }) => await login(page));

  test('load settings page and AI config tab', async ({ page }) => {
    await page.getByText('系统设置').first().click();
    await page.waitForURL('**/settings');
    await expect(page.getByText('AI 配置').first()).toBeVisible();
    await page.getByText('业务回复').first().click();
    await expect(page.getByPlaceholder(/gpt-4o|grok/).first()).toHaveValue(/.+/, { timeout: 10000 });
  });

  test('external order callback URL is visible', async ({ page }) => {
    await page.getByText('系统设置').first().click();
    await page.waitForURL('**/settings');
    await page.getByText('集成配置').first().click();
    await expect(page.getByText('/orders/callback').first()).toBeVisible();
  });
});
