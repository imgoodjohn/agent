import { test, expect } from '@playwright/test';
import { login, clickSearch } from './helpers';

test.describe('Orders', () => {
  test.beforeEach(async ({ page }) => await login(page));

  test('navigate to orders and view seeded order', async ({ page }) => {
    await page.getByText('订单管理').first().click();
    await page.waitForURL('**/orders');
    await expect(page.getByText('订单管理').first()).toBeVisible();
    await expect(page.locator('table')).toBeVisible();
  });

  test('search orders by order number', async ({ page }) => {
    await page.getByText('订单管理').first().click();
    await page.waitForURL('**/orders');
    const searchBox = page.getByPlaceholder(/搜索订单/);
    await searchBox.fill('ORD-');
    await clickSearch(page);
    await expect(page.locator('table')).toBeVisible();
  });
});
