import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import axios from 'axios';
import { ToolExecutor } from '../src/services/ai/toolExecutor';
import prisma from '../src/config/database';

describe('ToolExecutor', () => {
  const executor = new ToolExecutor();

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('searchProducts', () => {
    it('should search by multiple keywords', async () => {
      const product = await prisma.product.create({
        data: {
          sku: 'multi-key-001',
          name: 'Red Cotton Shirt',
          description: 'Comfortable summer shirt',
          price: 29.99,
          stock: 100,
          tags: ['shirt', 'cotton'],
        },
      });

      const result = await executor.searchProducts({ query: 'red cotton shirt' });
      expect(result.success).toBe(true);
      const data = result.data as any[];
      expect(data.length).toBeGreaterThan(0);
      expect(data.some((p) => p.id === product.id)).toBe(true);

      await prisma.product.delete({ where: { id: product.id } });
    });

    it('should not auto-add sku tag on exact SKU search (model calls add_customer_tag tool)', async () => {
      const customer = await prisma.customer.create({
        data: { phoneNumber: `+861390000${Date.now()}`, name: 'SKU Customer' },
      });

      const product = await prisma.product.create({
        data: { sku: `EXACT-SKU-${Date.now()}`, name: 'Exact Product', price: 10, stock: 10 },
      });

      const result = await executor.searchProducts({ query: product.sku, customerId: customer.id });
      expect(result.success).toBe(true);

      const updated = await prisma.customer.findUnique({ where: { id: customer.id } });
      expect(updated?.tags).not.toContain(`sku:${product.sku}`);

      await prisma.product.delete({ where: { id: product.id } });
      await prisma.customer.delete({ where: { id: customer.id } });
    });
  });

  describe('customer tag CRUD', () => {
    it('should add, list, update and delete customer tags', async () => {
      const customer = await prisma.customer.create({
        data: {
          phoneNumber: '+8613900000001',
          name: 'Tag Test',
        },
      });

      const add = await executor.addCustomerTag({ customerId: customer.id, tag: 'vip' });
      expect(add.success).toBe(true);

      const list = await executor.listCustomerTags({ customerId: customer.id });
      expect(list.success).toBe(true);
      expect((list.data as string[])).toContain('vip');

      const update = await executor.updateCustomerTag({
        customerId: customer.id,
        oldTag: 'vip',
        newTag: 'premium',
      });
      expect(update.success).toBe(true);

      const list2 = await executor.listCustomerTags({ customerId: customer.id });
      expect((list2.data as string[])).toContain('premium');
      expect((list2.data as string[])).not.toContain('vip');

      const remove = await executor.deleteCustomerTag({ customerId: customer.id, tag: 'premium' });
      expect(remove.success).toBe(true);

      const list3 = await executor.listCustomerTags({ customerId: customer.id });
      expect((list3.data as string[])).not.toContain('premium');

      await prisma.customer.delete({ where: { id: customer.id } });
    });
  });

  describe('listProductTags', () => {
    it('should return unique sorted product tags', async () => {
      const p1 = await prisma.product.create({
        data: { sku: 'tag-a', name: 'Product A', price: 1, stock: 1, tags: ['electronics', 'new'] },
      });
      const p2 = await prisma.product.create({
        data: { sku: 'tag-b', name: 'Product B', price: 2, stock: 2, tags: ['electronics', 'sale'] },
      });

      const result = await executor.listProductTags();
      expect(result.success).toBe(true);
      const tags = result.data as string[];
      expect(tags).toContain('electronics');
      expect(tags).toContain('new');
      expect(tags).toContain('sale');
      expect(new Set(tags).size).toBe(tags.length);

      await prisma.product.deleteMany({ where: { id: { in: [p1.id, p2.id] } } });
    });
  });

  describe('searchExternalNetwork', () => {
    it('should call configured external API', async () => {
      const config = await prisma.externalApiConfig.create({
        data: {
          name: 'test_search',
          baseUrl: 'https://api.example.com/search',
          apiKey: 'test-key',
        },
      });

      const mock = vi.spyOn(axios, 'get').mockResolvedValue({ data: { results: [] } } as any);
      const result = await executor.searchExternalNetwork({ query: 'iphone' });
      expect(result.success).toBe(true);
      expect(mock).toHaveBeenCalled();
      mock.mockRestore();

      await prisma.externalApiConfig.delete({ where: { id: config.id } });
    });

    it('should support template URL and resultPath extraction', async () => {
      const config = await prisma.externalApiConfig.create({
        data: {
          name: 'test_search_template',
          baseUrl: 'https://api.example.com/search?q={{query}}&limit={{limit}}',
          apiKey: 'test-key',
          resultPath: 'data.items',
        },
      });

      const mock = vi.spyOn(axios, 'get').mockResolvedValue({
        data: { data: { items: [{ name: 'iPhone' }] } },
      } as any);
      const result = await executor.searchExternalNetwork({ query: 'iphone', limit: 2 });
      expect(result.success).toBe(true);
      const data = result.data as any;
      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBe(1);
      expect(mock).toHaveBeenCalledWith('https://api.example.com/search?q=iphone&limit=2', expect.any(Object));
      mock.mockRestore();

      await prisma.externalApiConfig.delete({ where: { id: config.id } });
    });

    it('should return error when no external API is configured', async () => {
      await prisma.externalApiConfig.deleteMany();
      const result = await executor.searchExternalNetwork({ query: 'iphone' });
      expect(result.success).toBe(false);
      expect(result.error).toContain('No active external API');
    });
  });
});
