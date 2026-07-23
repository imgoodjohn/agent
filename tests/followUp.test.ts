import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

vi.mock('nodemailer');

import request from 'supertest';
import app from '../src/index';
import prisma from '../src/config/database';

describe('Customer Follow-up and Cron', () => {
  let token: string;
  let customerId: string;

  beforeAll(async () => {
    await prisma.$connect();

    const email = `cron-test-${Date.now()}@example.com`;
    const password = 'Password123!';

    await request(app).post('/api/auth/register').send({ email, password, role: 'admin' });
    const login = await request(app).post('/api/auth/login').send({ email, password });
    token = login.body.data.token;

    const customer = await prisma.customer.create({
      data: { phoneNumber: '+8613900008888', name: 'Cron Customer' },
    });
    customerId = customer.id;

    await prisma.conversation.create({
      data: {
        customerId,
        status: 'unread',
        messages: [{ id: 'msg1', from: 'customer', content: 'Hello', timestamp: new Date().toISOString() }],
        lastMessageAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
      },
    });
  });

  afterAll(async () => {
    await prisma.followUpLog.deleteMany({ where: { customerId } });
    await prisma.scheduledMessage.deleteMany({ where: { customerId } });
    await prisma.conversation.deleteMany({ where: { customerId } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.user.deleteMany({ where: { email: { contains: 'cron-test-' } } });
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.followUpLog.deleteMany({ where: { customerId } });
    await prisma.scheduledMessage.deleteMany({ where: { customerId } });
  });

  it('POST /api/cron/run-follow-ups should create scheduled messages for abandoned customers', async () => {
    const res = await request(app)
      .post('/api/cron/run-follow-ups')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.sent).toBeGreaterThan(0);

    const messages = await prisma.scheduledMessage.findMany({ where: { customerId } });
    expect(messages.length).toBeGreaterThan(0);
  });

  it('POST /api/cron/run-scheduled-messages should send pending messages', async () => {
    await request(app)
      .post('/api/cron/run-follow-ups')
      .set('Authorization', `Bearer ${token}`);

    const res = await request(app)
      .post('/api/cron/run-scheduled-messages')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.sent).toBeGreaterThan(0);
  });

  it('POST /api/cron/export-leads should generate CSV', async () => {
    const res = await request(app)
      .post('/api/cron/export-leads')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'admin@example.com' });

    expect(res.status).toBe(200);
    expect(res.body.data.recordCount).toBeGreaterThan(0);
    expect(res.body.data.filePath).toContain('leads-');

    await prisma.leadExport.deleteMany();
  });
});
