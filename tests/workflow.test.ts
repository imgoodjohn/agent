import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/index';
import prisma from '../src/config/database';

describe('Workflow Automation and Orders', () => {
  let token: string;
  let customerId: string;
  let productId: string;
  const callbackSecret = 'test-callback-secret';

  beforeAll(async () => {
    await prisma.$connect();

    const email = `workflow-test-${Date.now()}@example.com`;
    const password = 'Password123!';

    await request(app).post('/api/auth/register').send({ email, password, role: 'admin' });
    const login = await request(app).post('/api/auth/login').send({ email, password });
    token = login.body.data.token;

    const customer = await prisma.customer.create({
      data: { phoneNumber: '+8613900009999', name: 'Workflow Customer' },
    });
    customerId = customer.id;

    const product = await prisma.product.create({
      data: { sku: 'wf-001', name: 'Workflow Product', price: 99, stock: 50 },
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
    await prisma.workflowRule.deleteMany();
    await prisma.scheduledMessage.deleteMany();
    await prisma.integrationConfig.deleteMany();
    await prisma.user.deleteMany({ where: { email: { contains: 'workflow-test-' } } });
    await prisma.$disconnect();
  });

  it('POST /api/workflows/rules should create a workflow rule', async () => {
    const res = await request(app)
      .post('/api/workflows/rules')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Order follow-up',
        trigger: 'order_created',
        delayMinutes: 0,
        action: 'add_tag',
        payload: { tag: 'purchased' },
      });

    expect(res.status).toBe(201);
    expect(res.body.data.rule.action).toBe('add_tag');
  });

  it('POST /api/orders should create order and trigger workflow tag', async () => {
    const res = await request(app)
      .post('/api/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        customerId,
        productId,
        quantity: 1,
      });

    expect(res.status).toBe(201);
    expect(res.body.data.order.status).toBe('pending');

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    expect(customer?.tags).toContain('purchased');
  });

  it('POST /api/orders/callback should update status and trigger workflow', async () => {
    await prisma.workflowRule.create({
      data: {
        name: 'Order shipped message',
        trigger: 'order_status_changed',
        delayMinutes: 0,
        action: 'send_message',
        payload: { message: 'Your order has been shipped.' },
      },
    });

    const order = await prisma.order.findFirst({ where: { customerId } });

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

    const scheduled = await prisma.scheduledMessage.findMany({ where: { customerId } });
    expect(scheduled.length).toBeGreaterThan(0);
  });

  it('POST /api/workflows/run-scheduled should process pending messages', async () => {
    const res = await request(app)
      .post('/api/workflows/run-scheduled')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.sent).toBeGreaterThan(0);

    const pending = await prisma.scheduledMessage.count({ where: { sent: false } });
    expect(pending).toBe(0);
  });

  it('POST /api/workflows/rules supports WhatsApp template payload', async () => {
    const res = await request(app)
      .post('/api/workflows/rules')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Template follow-up',
        trigger: 'conversation_closed',
        delayMinutes: 0,
        action: 'send_message',
        payload: { templateName: 'hello_world', message: 'fallback text' },
      });

    expect(res.status).toBe(201);
    expect(res.body.data.rule.payload.templateName).toBe('hello_world');
  });
});
