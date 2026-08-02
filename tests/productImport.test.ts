import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/index';
import prisma from '../src/config/database';

describe('Product Import', () => {
  let token: string;

  beforeAll(async () => {
    await prisma.$connect();

    const email = `product-import-test-${Date.now()}@example.com`;
    const password = 'Password123!';

    await request(app).post('/api/auth/register').send({ email, password, role: 'admin' });
    const login = await request(app).post('/api/auth/login').send({ email, password });
    token = login.body.data.token;
  });

  afterAll(async () => {
    await prisma.product.deleteMany({
      where: { sku: { in: ['IMPORT-001', 'IMPORT-002', 'IMPORT-003'] } },
    });
    await prisma.user.deleteMany({ where: { email: { contains: 'product-import-test-' } } });
    await prisma.$disconnect();
  });

  it('GET /api/products/template returns CSV import template', async () => {
    const res = await request(app)
      .get('/api/products/template')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.text).toContain('sku,name,description,price,stock,category,tags,imageUrl');
  });

  it('POST /api/products/import creates and updates products from CSV', async () => {
    const csv = [
      'sku,name,description,price,stock,category,tags,imageUrl',
      'IMPORT-001,Imported Product A,A product A,19.99,50,Category A,"tag1,tag2",http://example.com/a.png',
      'IMPORT-002,Imported Product B,A product B,29.99,30,Category B,tag3,http://example.com/b.png',
    ].join('\n');

    const res = await request(app)
      .post('/api/products/import')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from(csv), 'products.csv');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.data.created).toBe(2);
    expect(res.body.data.updated).toBe(0);
    expect(res.body.data.errors).toHaveLength(0);

    const products = await prisma.product.findMany({ where: { sku: { in: ['IMPORT-001', 'IMPORT-002'] } } });
    expect(products.length).toBe(2);
    expect(products.some((p) => p.sku === 'IMPORT-001' && p.category === 'Category A')).toBe(true);
  });

  it('POST /api/products/import updates existing product by SKU', async () => {
    const csv = [
      'sku,name,description,price,stock,category,tags,imageUrl',
      'IMPORT-001,Updated Product A,An updated product,24.99,60,Category A,"tag1,tag2",http://example.com/a.png',
    ].join('\n');

    const res = await request(app)
      .post('/api/products/import')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from(csv), 'products.csv');

    expect(res.status).toBe(200);
    expect(res.body.data.created).toBe(0);
    expect(res.body.data.updated).toBe(1);

    const product = await prisma.product.findUnique({ where: { sku: 'IMPORT-001' } });
    expect(product?.name).toBe('Updated Product A');
    expect(Number(product?.price)).toBe(24.99);
    expect(product?.stock).toBe(60);
  });

  it('POST /api/products/import reports missing required fields and partial success', async () => {
    const csv = [
      'sku,name,description,price,stock,category,tags,imageUrl',
      'IMPORT-003,Valid Product C,Valid,9.99,10,Category C,,',
      ',,No name,1.99,1,Category D,,',
    ].join('\n');

    const res = await request(app)
      .post('/api/products/import')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from(csv), 'products.csv');

    expect(res.status).toBe(200);
    expect(res.body.data.created).toBe(1);
    expect(res.body.data.errors.length).toBeGreaterThan(0);
    expect(res.body.data.errors[0]).toContain('name');
  });
});
