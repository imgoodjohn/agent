import { test, expect } from '@playwright/test';
import { login, clickSearch } from './helpers';
import fs from 'fs';
import path from 'path';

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

  test('download product import template', async ({ page }) => {
    await page.goto('/products');
    await page.waitForURL('**/products');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '下载模板' }).click(),
    ]);

    expect(download.suggestedFilename()).toBe('product_template.csv');
  });

  test('import products from CSV', async ({ page }) => {
    await page.goto('/products');
    await page.waitForURL('**/products');

    const sku = `E2E-IMPORT-${Date.now()}`;
    const csv = `sku,name,description,price,stock,category,tags,imageUrl\n${sku},E2E Imported Product,E2E import test,9.99,10,E2E,"tag1,tag2",`;
    const csvPath = path.join('/tmp', `${sku}.csv`);
    fs.writeFileSync(csvPath, csv);

    const [fileChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: '批量导入' }).click(),
    ]);
    await fileChooser.setFiles(csvPath);

    await expect(page.getByText(/导入完成/)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('E2E Imported Product')).toBeVisible({ timeout: 10000 });

    fs.unlinkSync(csvPath);
  });
});
