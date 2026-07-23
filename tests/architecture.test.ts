import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'fs';
import { join } from 'path';
import app from '../src/index';
import prisma from '../src/config/database';

describe('System Design and Architecture Setup', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('Environment and Server', () => {
    it('should have required environment variables', () => {
      expect(process.env.DATABASE_URL).toBeDefined();
      expect(process.env.JWT_SECRET).toBeDefined();
      expect(process.env.OPENAI_API_KEY).toBeDefined();
    });

    it('should not reference Ollama in required env files', () => {
      const example = readFileSync(join(__dirname, '../.env.example'), 'utf-8');
      const testEnv = readFileSync(join(__dirname, '../.env.test'), 'utf-8');
      expect(example.toLowerCase()).not.toContain('ollama_api_url');
      expect(testEnv.toLowerCase()).not.toContain('ollama_api_url');
    });

    it('GET /health should return 200', async () => {
      const response = await request(app).get('/health');
      expect(response.status).toBe(200);
      expect(response.body.status).toBe('ok');
    });
  });

  describe('Database Schema', () => {
    const requiredTables = [
      'system_configs',
      'ai_configs',
      'translation_configs',
      'external_api_configs',
      'integration_configs',
      'customers',
      'conversations',
      'products',
      'orders',
    ];

    it.each(requiredTables)('table %s should exist', async (table) => {
      const result = await prisma.$queryRawUnsafe<{ exists: string | null }[]>(
        `SELECT to_regclass('public.${table}')::text as exists`
      );
      expect(result[0].exists).toBeTruthy();
    });

    it('should support backend-managed AI config', async () => {
      const config = await prisma.aiConfig.create({
        data: {
          purpose: 'chat',
          provider: 'openai',
          apiKey: 'sk-test',
          apiUrl: 'https://api.openai.com/v1',
          modelName: 'gpt-4',
          temperature: 0.7,
          maxTokens: 1000,
        },
      });

      expect(config.id).toBeDefined();
      expect(config.provider).toBe('openai');
      expect(config.apiKey).toBe('sk-test');

      await prisma.aiConfig.delete({ where: { id: config.id } });
    });

    it('should support external API config for product search', async () => {
      const config = await prisma.externalApiConfig.create({
        data: {
          name: 'product_search',
          baseUrl: 'https://api.example.com',
          apiKey: 'external-test-key',
          headers: { 'X-Api-Version': 'v1' },
        },
      });

      expect(config.name).toBe('product_search');

      await prisma.externalApiConfig.delete({ where: { id: config.id } });
    });
  });

  describe('Technical Blueprint', () => {
    it('should mention OpenAI SDK and backend-managed credentials', () => {
      const blueprint = readFileSync(join(__dirname, '../docs/TECHNICAL_BLUEPRINT.md'), 'utf-8');
      expect(blueprint).toContain('OpenAI SDK');
      expect(blueprint).toContain('后台');
      expect(blueprint).toContain('AiConfig');
    });

    it('should not mention Ollama in blueprint', () => {
      const blueprint = readFileSync(join(__dirname, '../docs/TECHNICAL_BLUEPRINT.md'), 'utf-8');
      const stripped = blueprint.toLowerCase().replace(/不需要\s+ollama/g, '');
      expect(stripped).not.toContain('ollama');
    });

    it('should define the required configuration tables', () => {
      const blueprint = readFileSync(join(__dirname, '../docs/TECHNICAL_BLUEPRINT.md'), 'utf-8');
      expect(blueprint).toContain('system_configs');
      expect(blueprint).toContain('ai_configs');
      expect(blueprint).toContain('translation_configs');
      expect(blueprint).toContain('external_api_configs');
    });
  });
});
