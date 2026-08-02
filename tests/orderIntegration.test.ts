import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/index';
import prisma from '../src/config/database';

describe('Order System API Integration', () => {
  let token: string;
  let customerId: string;
  let productId: string;
  const callbackSecret = 'order-integration-callback-secret';

  beforeAll(async () => {
    await prisma.$connect();

    const email = `order-integration-test-${Date.now()}@example.com`;
    const password = 'Password123!';

    await request(app).post('/api/auth/register').send({ email, password, role: 'admin' });
    const login = await request(app).post('/api/auth/login').send({ email, password });
    token = login.body.data.token;

    const customer = await prisma.customer.create({
      data: { phoneNumber: '+8613900005555', name: 'Order Customer' },
    });
    customerId = customer.id;

    const product = await prisma.product.create({
      data: { sku: 'order-sku-001', name: 'Order Product', price: 100, stock: 50 },
    });
    productId = product.id;

    await prisma.integrationConfig.create({
      data: { externalOrderCallbackSecret: callbackSecret, isActive: true },
    });
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { customerId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.integrationConfig.deleteMany();
    await prisma.user.deleteMany({ where: { email: { contains: 'order-integration-test-' } } });
    await prisma.$disconnect();
  });

  it('POST /api/orders creates a delivery order with address and SKU info', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        customerId,
        productId,
        orderType: 'delivery',
        quantity: 2,
        shippingAddress: '123 Main St, City',
        consultedSku: 'order-sku-001',
        summary: 'Customer confirmed purchase and provided address',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.order.orderType).toBe('delivery');
    expect(res.body.data.order.consultedSku).toBe('order-sku-001');
    expect(res.body.data.order.shippingAddress).toBe('123 Main St, City');
    expect(res.body.data.order.phoneNumber).toBe('+8613900005555');
  });

  it('POST /api/orders creates an appointment order without product', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        customerId,
        orderType: 'appointment',
        consultedSku: 'order-sku-001',
        summary: 'Customer wants to see the product in store',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.order.orderType).toBe('appointment');
    expect(res.body.data.order.totalAmount).toBe(0);
  });

  it('GET /api/orders/history/:customerId returns customer order history', async () => {
    const res = await request(app)
      .get(`/api/orders/history/${customerId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.orders.length).toBeGreaterThan(0);
    expect(res.body.data.orders[0].customerId).toBe(customerId);
  });

  it('POST /api/orders/callback updates status from external system', async () => {
    const order = await prisma.order.findFirst({ where: { customerId, orderType: 'delivery' } });

    const res = await request(app)
      .post('/api/orders/callback')
      .send({
        ext_order_id: order?.orderNumber,
        cs_customer_id: customerId,
        status: 'shipped',
        secret: callbackSecret,
      });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');

    const updated = await prisma.order.findUnique({ where: { id: order?.id } });
    expect(updated?.status).toBe('shipped');
  });
});
