import { test, expect } from '@playwright/test';
import { login, clickSearch } from './helpers';

test.describe('Products', () => {
  test.beforeEach(async ({ page }) => await login(page));

  test('navigate to products and list seeded product', async ({ page }) => {
    await page.getByText('商品管理').first().click();
    await page.waitForURL('**/products');
    await expect(page.getByText('E2E Product')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('table')).toBeVisible();
  });

  test('search product by name', async ({ page }) => {
    await page.getByText('商品管理').first().click();
    await page.waitForURL('**/products');
    const searchBox = page.getByPlaceholder(/搜索商品/);
    await searchBox.fill('E2E Product');
    await clickSearch(page);
    await expect(page.getByText('E2E Product')).toBeVisible({ timeout: 10000 });
  });
});
