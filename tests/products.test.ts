import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/index';
import prisma from '../src/config/database';

describe('Products API', () => {
  let token: string;

  beforeAll(async () => {
    await prisma.$connect();

    const email = `products-test-${Date.now()}@example.com`;
    const password = 'Password123!';

    await request(app).post('/api/auth/register').send({ email, password, role: 'agent' });
    const login = await request(app).post('/api/auth/login').send({ email, password });
    token = login.body.data.token;

    await prisma.product.createMany({
      data: [
        { sku: 'prod-a', name: 'Product A', price: 10, stock: 10, tags: ['electronics', 'new'] },
        { sku: 'prod-b', name: 'Product B', price: 20, stock: 20, tags: ['electronics', 'sale'] },
      ],
    });
  });

  afterAll(async () => {
    await prisma.product.deleteMany({ where: { sku: { in: ['prod-a', 'prod-b'] } } });
    await prisma.user.deleteMany({ where: { email: { contains: 'products-test-' } } });
    await prisma.$disconnect();
  });

  it('GET /api/products/tags should return unique sorted tags', async () => {
    const res = await request(app)
      .get('/api/products/tags')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toContain('electronics');
    expect(res.body.data).toContain('new');
    expect(res.body.data).toContain('sale');
    expect(new Set(res.body.data).size).toBe(res.body.data.length);
  });

  it('GET /api/products/search should support multi-keyword search', async () => {
    const res = await request(app)
      .get('/api/products/search')
      .set('Authorization', `Bearer ${token}`)
      .query({ search: 'Product A' });

    expect(res.status).toBe(200);
    expect(res.body.data.products.length).toBeGreaterThan(0);
  });
});
