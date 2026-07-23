import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/index';
import prisma from '../src/config/database';

describe('Cron admin logs', () => {
  let token: string;

  beforeAll(async () => {
    await prisma.$connect();

    const email = `cron-logs-test-${Date.now()}@example.com`;
    const password = 'Password123!';

    await request(app).post('/api/auth/register').send({ email, password, role: 'admin' });
    const login = await request(app).post('/api/auth/login').send({ email, password });
    token = login.body.data.token;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { contains: 'cron-logs-test-' } } });
    await prisma.$disconnect();
  });

  it('GET /api/cron/follow-up-logs returns logs', async () => {
    const res = await request(app)
      .get('/api/cron/follow-up-logs')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.logs)).toBe(true);
  });

  it('GET /api/cron/scheduled-messages returns messages', async () => {
    const res = await request(app)
      .get('/api/cron/scheduled-messages')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.messages)).toBe(true);
  });

  it('GET /api/cron/lead-exports returns exports', async () => {
    const res = await request(app)
      .get('/api/cron/lead-exports')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.exports)).toBe(true);
  });
});
