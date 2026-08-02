import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/index';
import prisma from '../src/config/database';

describe('Order External Callback Boundaries', () => {
  let token: string;
  let customerId: string;
  let productId: string;
  let orderNumber: string;
  const callbackSecret = 'boundary-callback-secret';

  beforeAll(async () => {
    await prisma.$connect();

    const email = `order-callback-test-${Date.now()}@example.com`;
    const password = 'Password123!';

    await request(app).post('/api/auth/register').send({ email, password, role: 'admin' });
    const login = await request(app).post('/api/auth/login').send({ email, password });
    token = login.body.data.token;

    const customer = await prisma.customer.create({
      data: { phoneNumber: '+8613900007777', name: 'Callback Customer' },
    });
    customerId = customer.id;

    const product = await prisma.product.create({
      data: { sku: 'callback-sku-001', name: 'Callback Product', price: 50, stock: 50 },
    });
    productId = product.id;

    await prisma.integrationConfig.create({
      data: { externalOrderCallbackSecret: callbackSecret, isActive: true },
    });

    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ customerId, productId, quantity: 1 });

    orderNumber = res.body.data.order.orderNumber;
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { customerId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.integrationConfig.deleteMany();
    await prisma.user.deleteMany({ where: { email: { contains: 'order-callback-test-' } } });
    await prisma.$disconnect();
  });

  it('rejects callback without required fields', async () => {
    const res = await request(app)
      .post('/api/orders/callback')
      .send({ status: 'shipped', secret: callbackSecret });

    expect(res.status).toBe(400);
    expect(res.body.status).toBe('error');
  });

  it('rejects callback with invalid status', async () => {
    const res = await request(app)
      .post('/api/orders/callback')
      .send({ ext_order_id: orderNumber, status: 'unknown_status', secret: callbackSecret });

    expect(res.status).toBe(400);
  });

  it('rejects callback with wrong secret', async () => {
    const res = await request(app)
      .post('/api/orders/callback')
      .send({
        ext_order_id: orderNumber,
        cs_customer_id: customerId,
        status: 'shipped',
        secret: 'wrong-secret',
      });

    expect(res.status).toBe(403);
  });

  it('rejects callback when customer not found', async () => {
    const res = await request(app)
      .post('/api/orders/callback')
      .send({
        ext_order_id: 'NON-EXISTENT-ORDER',
        cs_customer_id: '00000000-0000-0000-0000-000000000000',
        status: 'shipped',
        secret: callbackSecret,
      });

    expect(res.status).toBe(404);
  });

  it('successfully updates internal order status by external order number', async () => {
    const res = await request(app)
      .post('/api/orders/callback')
      .send({
        ext_order_id: orderNumber,
        cs_customer_id: customerId,
        status: 'shipped',
        secret: callbackSecret,
      });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');

    const order = await prisma.order.findUnique({ where: { orderNumber } });
    expect(order?.status).toBe('shipped');
  });

  it('rejects internal PATCH /api/orders/:id/status endpoint after making status read-only', async () => {
    const order = await prisma.order.findUnique({ where: { orderNumber } });
    const res = await request(app)
      .patch(`/api/orders/${order?.id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'delivered' });

    expect(res.status).toBe(404);
  });
});
