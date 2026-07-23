import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

vi.mock('openai');

import { AIService } from '../src/services/ai/aiService';
import prisma from '../src/config/database';

describe('AI Service', () => {
  beforeAll(async () => {
    await prisma.$connect();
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
    await prisma.$disconnect();
  });

  it('detectLanguage should return an ISO code', async () => {
    const service = new AIService('translation');
    const lang = await service.detectLanguage('Olá, tudo bem?');
    expect(lang).toBe('pt');
  });

  it('translateText should parse JSON response', async () => {
    const service = new AIService('translation');
    const result = await service.translateText('你好', 'en');
    expect(result.translatedText).toBe('translated-to-en');
    expect(result.confidence).toBe(0.92);
  });

  it('voiceToText should return transcription', async () => {
    const service = new AIService('voice');
    const result = await service.voiceToText(Buffer.from('fake-audio'), 'audio/ogg');
    expect(result.text).toBe('Hello world');
    expect(result.language).toBe('en');
    expect(result.confidence).toBeGreaterThan(0);
  });
});
