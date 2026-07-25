import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/index';
import prisma from '../src/config/database';

describe('Tagging System', () => {
  let token: string;
  let customerId: string;

  beforeAll(async () => {
    await prisma.$connect();

    const email = `tags-test-${Date.now()}@example.com`;
    const password = 'Password123!';

    await request(app).post('/api/auth/register').send({ email, password, role: 'agent' });
    const login = await request(app).post('/api/auth/login').send({ email, password });
    token = login.body.data.token;

    const customer = await prisma.customer.create({
      data: { phoneNumber: '+8613900007777', name: 'Tag Customer', tags: ['vip', 'electronics'] },
    });
    customerId = customer.id;
  });

  afterAll(async () => {
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.user.deleteMany({ where: { email: { contains: 'tags-test-' } } });
    await prisma.$disconnect();
  });

  it('GET /api/customers?tags= should filter by multiple tags', async () => {
    const res = await request(app)
      .get('/api/customers')
      .set('Authorization', `Bearer ${token}`)
      .query({ tags: 'vip,electronics' });

    expect(res.status).toBe(200);
    expect(res.body.data.customers.length).toBeGreaterThan(0);
    expect(res.body.data.customers[0].tags).toContain('vip');
  });

  it('POST /api/customers/search-by-tags should return customers with all tags', async () => {
    const res = await request(app)
      .post('/api/customers/search-by-tags')
      .set('Authorization', `Bearer ${token}`)
      .send({ tags: ['vip', 'electronics'] });

    expect(res.status).toBe(200);
    expect(res.body.data.customers.length).toBeGreaterThan(0);
  });

  it('PATCH /api/customers/:id/tags should add and remove tags', async () => {
    const addRes = await request(app)
      .patch(`/api/customers/${customerId}/tags`)
      .set('Authorization', `Bearer ${token}`)
      .send({ add: ['new-tag'] });

    expect(addRes.status).toBe(200);
    expect(addRes.body.data.customer.tags).toContain('new-tag');

    const removeRes = await request(app)
      .patch(`/api/customers/${customerId}/tags`)
      .set('Authorization', `Bearer ${token}`)
      .send({ remove: ['new-tag'] });

    expect(removeRes.status).toBe(200);
    expect(removeRes.body.data.customer.tags).not.toContain('new-tag');
  });

  it('toolExecutor.searchProducts does not auto-add sku tag; add_customer_tag tool is available', async () => {
    const { ToolExecutor } = await import('../src/services/ai/toolExecutor');
    const executor = new ToolExecutor();

    const customer = await prisma.customer.create({
      data: { phoneNumber: `+861390000${Date.now()}`, name: 'Sku Tag Customer' },
    });

    const product = await prisma.product.create({
      data: { sku: `TAG-SKU-${Date.now()}`, name: 'Tag Product', price: 20, stock: 30 },
    });

    const result = await executor.searchProducts({ query: product.sku, customerId: customer.id });
    expect(result.success).toBe(true);

    const updated = await prisma.customer.findUnique({ where: { id: customer.id } });
    expect(updated?.tags).not.toContain(`sku:${product.sku}`);

    // The agent can still call add_customer_tag for custom business tags
    const add = await executor.addCustomerTag({ customerId: customer.id, tag: 'interested' });
    expect(add.success).toBe(true);

    // Internal tags like sku: are extracted automatically; manual add is rejected
    const skuAdd = await executor.addCustomerTag({ customerId: customer.id, tag: `sku:${product.sku}` });
    expect(skuAdd.success).toBe(false);

    await prisma.product.delete({ where: { id: product.id } });
    await prisma.customer.delete({ where: { id: customer.id } });
  });
});
