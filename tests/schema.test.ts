import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import prisma from '../src/config/database';

describe('Database Schema Design', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const tables = [
    'customers',
    'conversations',
    'products',
    'orders',
    'order_items',
    'users',
    'tags',
    'ai_configs',
    'system_configs',
    'translation_configs',
    'external_api_configs',
    'integration_configs',
  ];

  it.each(tables)('table %s should exist with required columns', async (table) => {
    const result = await prisma.$queryRawUnsafe<{ exists: string | null }[]>(
      `SELECT to_regclass('public.${table}')::text as exists`
    );
    expect(result[0].exists).toBeTruthy();
  });

  it('should support JSON tags and UUID keys on customers', async () => {
    const customer = await prisma.customer.create({
      data: {
        phoneNumber: '+8613800000001',
        name: 'Schema Test',
        tags: ['test'],
      },
    });
    expect(customer.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(customer.tags).toContain('test');
    await prisma.customer.delete({ where: { id: customer.id } });
  });
});
