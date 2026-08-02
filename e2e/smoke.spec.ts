import { test, expect } from '@playwright/test';
import { login, logout } from './helpers';

test.describe('Smoke', () => {
  test('all main pages load after login', async ({ page }) => {
    await login(page);

    const pages = [
      { label: '客户管理', path: '/customers' },
      { label: '商品管理', path: '/products' },
      { label: '订单管理', path: '/orders' },
      { label: '知识库', path: '/knowledge' },
      { label: '工作流', path: '/workflows' },
      { label: '用户管理', path: '/users' },
      { label: '系统设置', path: '/settings' },
    ];

    for (const p of pages) {
      await page.getByText(p.label).first().click();
      await page.waitForURL(`**${p.path}`);
      await expect(page.locator('body')).toContainText(p.label, { timeout: 10000 });
    }

    await logout(page);
    await expect(page.getByRole('button', { name: /登\s*录/ })).toBeVisible();
  });
});
