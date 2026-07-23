import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/index';
import prisma from '../src/config/database';

describe('Unified Real-time Inbox', () => {
  let token: string;
  let customerId: string;
  let conversationId: string;

  beforeAll(async () => {
    await prisma.$connect();

    const email = `inbox-test-${Date.now()}@example.com`;
    const password = 'Password123!';

    await request(app).post('/api/auth/register').send({ email, password, role: 'agent' });
    const login = await request(app).post('/api/auth/login').send({ email, password });
    token = login.body.data.token;

    const customer = await prisma.customer.create({
      data: {
        phoneNumber: '+8613900001234',
        name: 'Inbox Customer',
        tags: ['vip'],
      },
    });
    customerId = customer.id;

    const conversation = await prisma.conversation.create({
      data: {
        customerId,
        status: 'unread',
        messages: [],
        lastMessageAt: new Date(),
      },
    });
    conversationId = conversation.id;
  });

  afterAll(async () => {
    await prisma.conversation.deleteMany({ where: { customerId } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.user.deleteMany({ where: { email: { contains: 'inbox-test-' } } });
    await prisma.$disconnect();
  });

  it('GET /api/inbox/conversations should return list with status filter', async () => {
    const res = await request(app)
      .get('/api/inbox/conversations')
      .set('Authorization', `Bearer ${token}`)
      .query({ status: 'unread' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.data.conversations.some((c: any) => c.id === conversationId)).toBe(true);
  });

  it('GET /api/inbox/conversations should filter by customer tag', async () => {
    const res = await request(app)
      .get('/api/inbox/conversations')
      .set('Authorization', `Bearer ${token}`)
      .query({ tags: 'vip' });

    expect(res.status).toBe(200);
    expect(res.body.data.conversations.some((c: any) => c.id === conversationId)).toBe(true);
  });

  it('PUT /api/inbox/conversations/:id/status should update status', async () => {
    const res = await request(app)
      .put(`/api/inbox/conversations/${conversationId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'processing' });

    expect(res.status).toBe(200);
    expect(res.body.data.conversation.status).toBe('processing');
  });

  it('PUT /api/inbox/conversations/:id/notes should save internal notes', async () => {
    const res = await request(app)
      .put(`/api/inbox/conversations/${conversationId}/notes`)
      .set('Authorization', `Bearer ${token}`)
      .send({ notes: 'Internal note content' });

    expect(res.status).toBe(200);
    expect(res.body.data.conversation.internalNotes).toBe('Internal note content');
  });

  it('POST /api/inbox/conversations/:id/take-over should take over conversation', async () => {
    const res = await request(app)
      .post(`/api/inbox/conversations/${conversationId}/take-over`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.conversation.status).toBe('processing');
  });

  it('POST /api/inbox/conversations/:id/switch-to-ai should switch to AI', async () => {
    const res = await request(app)
      .post(`/api/inbox/conversations/${conversationId}/switch-to-ai`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
  });

  it('GET /api/inbox/stats should return statistics', async () => {
    const res = await request(app)
      .get('/api/inbox/stats')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.data).toHaveProperty('total');
  });
});
