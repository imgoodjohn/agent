import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

describe('Documentation', () => {
  const docsDir = join(process.cwd(), 'docs');

  it('API.md contains core endpoint sections', () => {
    const file = join(docsDir, 'API.md');
    expect(existsSync(file)).toBe(true);
    const content = readFileSync(file, 'utf-8');
    expect(content).toContain('/api/inbox/conversations');
    expect(content).toContain('create_order');
    expect(content).toContain('/api/meta/accounts');
  });

  it('DEPLOYMENT.md contains Docker and SSL instructions', () => {
    const file = join(docsDir, 'DEPLOYMENT.md');
    expect(existsSync(file)).toBe(true);
    const content = readFileSync(file, 'utf-8');
    expect(content).toContain('docker-compose');
    expect(content).toContain('SSL');
    expect(content).toContain('DATABASE_URL');
  });

  it('ADMIN_GUIDE.md covers workflow and Meta ads', () => {
    const file = join(docsDir, 'ADMIN_GUIDE.md');
    expect(existsSync(file)).toBe(true);
    const content = readFileSync(file, 'utf-8');
    expect(content).toContain('工作流自动化');
    expect(content).toContain('Meta 广告');
    expect(content).toContain('线索日报');
  });

  it('LOAD_TEST_REPORT.md exists and has results', () => {
    const file = join(docsDir, 'LOAD_TEST_REPORT.md');
    expect(existsSync(file)).toBe(true);
    const content = readFileSync(file, 'utf-8');
    expect(content).toContain('RPS');
    expect(content).toContain('成功');
  });
});
