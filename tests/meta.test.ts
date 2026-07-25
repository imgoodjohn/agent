import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import request from 'supertest';
import nock from 'nock';
import app from '../src/index';
import prisma from '../src/config/database';

describe('Meta Ad Synchronization', () => {
  let token: string;
  let accountId: string;

  beforeAll(async () => {
    await prisma.$connect();

    const email = `meta-test-${Date.now()}@example.com`;
    const password = 'Password123!';

    await request(app).post('/api/auth/register').send({ email, password, role: 'admin' });
    const login = await request(app).post('/api/auth/login').send({ email, password });
    token = login.body.data.token;
  });

  afterEach(() => {
    nock.cleanAll();
  });

  afterAll(async () => {
    await prisma.metaAdCampaign.deleteMany();
    await prisma.metaAdReport.deleteMany();
    await prisma.metaAdAccount.deleteMany();
    await prisma.budgetRule.deleteMany();
    await prisma.user.deleteMany({ where: { email: { contains: 'meta-test-' } } });
    await prisma.$disconnect();
  });

  it('POST /api/meta/accounts should create an account', async () => {
    const res = await request(app)
      .post('/api/meta/accounts')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Test Meta Account',
        accountId: 'act_123456',
        accessToken: 'fake-token',
      });

    expect(res.status).toBe(201);
    expect(res.body.data.account.name).toBe('Test Meta Account');
    accountId = res.body.data.account.id;
  });

  it('GET /api/meta/accounts should list accounts', async () => {
    const res = await request(app)
      .get('/api/meta/accounts')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.accounts.length).toBeGreaterThan(0);
  });

  it('POST /api/meta/sync/:id should sync campaigns and generate report', async () => {
    nock('https://graph.facebook.com')
      .get(/\/v18\.0\/act_123456\/campaigns/)
      .query(true)
      .reply(200, {
        data: [
          {
            id: 'camp_001',
            name: 'Campaign 1',
            status: 'ACTIVE',
            daily_budget: '10000',
            budget_remaining: '50000',
          },
        ],
      });

    nock('https://graph.facebook.com')
      .persist()
      .get(/\/v18\.0\/camp_001\/insights/)
      .query(true)
      .reply(200, {
        data: [
          {
            date_start: '2026-07-24',
            date_stop: '2026-07-24',
            spend: '50.00',
            impressions: '1000',
            actions: [{ action_type: 'lead', value: '2' }],
          },
        ],
      });

    nock('https://graph.facebook.com')
      .get(/\/v18\.0\/camp_001\/adsets/)
      .query(true)
      .reply(200, {
        data: [
          {
            id: 'adset_001',
            name: 'Adset 1',
            status: 'ACTIVE',
            daily_budget: '5000',
          },
        ],
      });

    nock('https://graph.facebook.com')
      .persist()
      .get(/\/v18\.0\/adset_001\/insights/)
      .query(true)
      .reply(200, {
        data: [
          {
            date_start: '2026-07-24',
            date_stop: '2026-07-24',
            spend: '20.00',
            impressions: '500',
            actions: [{ action_type: 'lead', value: '1' }],
          },
        ],
      });

    const res = await request(app)
      .post(`/api/meta/sync/${accountId}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.campaigns).toBe(1);
    expect(res.body.data.adsets).toBe(1);
    expect(res.body.data.spend).toBe(50);
    expect(res.body.data.leads).toBe(2);

    const campaigns = await prisma.metaAdCampaign.findMany({ where: { accountId } });
    expect(campaigns.length).toBe(1);
    expect(campaigns[0].leads).toBe(2);
  });

  it('GET /api/meta/reports/daily should return daily report', async () => {
    const res = await request(app)
      .get('/api/meta/reports/daily')
      .set('Authorization', `Bearer ${token}`)
      .query({ accountId });

    expect(res.status).toBe(200);
    expect(res.body.data.summary.spend).toBe(50);
    expect(res.body.data.summary.leads).toBe(2);
  });

  it('POST /api/meta/budget-rules and apply-budget-rules should adjust campaigns', async () => {
    await request(app)
      .post('/api/meta/budget-rules')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'High CPL decrease',
        metric: 'cpl',
        operator: 'lt',
        threshold: 100,
        action: 'increase',
        amount: 10,
      });

    nock('https://graph.facebook.com')
      .post(/\/v18\.0\/camp_001/)
      .query(true)
      .reply(200, { success: true });

    const res = await request(app)
      .post('/api/meta/apply-budget-rules')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.results.length).toBeGreaterThan(0);
  });
});
