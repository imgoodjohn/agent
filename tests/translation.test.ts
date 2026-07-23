import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

vi.mock('openai');

import request from 'supertest';
import app from '../src/index';
import prisma from '../src/config/database';

describe('Translation API', () => {
  let token: string;

  beforeAll(async () => {
    await prisma.$connect();

    const email = `translation-test-${Date.now()}@example.com`;
    const password = 'Password123!';

    await request(app).post('/api/auth/register').send({ email, password, role: 'agent' });
    const login = await request(app).post('/api/auth/login').send({ email, password });
    token = login.body.data.token;

    await prisma.aiConfig.create({
      data: {
        purpose: 'translation',
        provider: 'openai',
        modelName: 'gpt-4',
        apiKey: 'test-key',
      },
    });
  });

  afterAll(async () => {
    await prisma.aiConfig.deleteMany({ where: { purpose: 'translation' } });
    await prisma.user.deleteMany({ where: { email: { contains: 'translation-test-' } } });
    await prisma.$disconnect();
  });

  it('POST /api/translate/detect should return language', async () => {
    const res = await request(app)
      .post('/api/translate/detect')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Olá, como vai?' });

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('language');
  });

  it('POST /api/translate should translate text', async () => {
    const res = await request(app)
      .post('/api/translate')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: '你好', targetLanguage: 'en' });

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('translatedText');
    expect(res.body.data).toHaveProperty('confidence');
  });

  it('POST /api/translate/batch should translate multiple texts', async () => {
    const res = await request(app)
      .post('/api/translate/batch')
      .set('Authorization', `Bearer ${token}`)
      .send({ texts: ['你好', '谢谢'], targetLanguage: 'en' });

    expect(res.status).toBe(200);
    expect(res.body.data.translations).toHaveLength(2);
  });
});
