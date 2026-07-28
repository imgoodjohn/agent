import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import prisma from '../src/config/database';
import { whatsAppQueue } from '../src/services/queue/messageQueue';
import app from '../src/index';
import request from 'supertest';

vi.mock('openai');

describe('Stress tests', () => {
  beforeAll(async () => {
    await prisma.$connect();
    await prisma.aiConfig.deleteMany({ where: { purpose: 'chat' } });
    await prisma.aiConfig.create({
      data: {
        purpose: 'chat',
        provider: 'openai',
        modelName: 'gpt-4',
        apiKey: 'test-key',
        isActive: true,
      },
    });
    await prisma.integrationConfig.deleteMany({});
    await prisma.integrationConfig.create({
      data: {
        whatsappAccessToken: 'test-token',
        whatsappPhoneNumberId: 'test-phone-id',
        testMode: true,
        isActive: true,
      },
    });
  });

  afterAll(async () => {
    await prisma.customer.deleteMany({
      where: { phoneNumber: { startsWith: '+861500000' } },
    });
    await prisma.$disconnect();
  });

  it('should handle 100 concurrent /health requests', async () => {
    const promises = Array.from({ length: 100 }, () => request(app).get('/health'));
    const responses = await Promise.all(promises);
    const successCount = responses.filter((r) => r.status === 200).length;
    expect(successCount).toBe(100);
  });

  it(
    'should process 1500 concurrent incoming WhatsApp messages without crashes or loss',
    async () => {
      const total = 1500;
      const start = Date.now();

      const jobs = Array.from({ length: total }, (_, i) => {
        const phone = `+861500000${i.toString().padStart(4, '0')}`;
        return whatsAppQueue.enqueueIncoming(phone, {
          from: phone,
          type: 'text',
          text: { body: `Stress message ${i}` },
          timestamp: Date.now(),
          profile: { name: `Customer ${i}` },
        });
      });

      await Promise.all(jobs);

      // Wait until the queue drains
      let stats = whatsAppQueue.getStats();
      while (stats.queueLength > 0 || stats.currentProcessing > 0) {
        if (Date.now() - start > 300_000) {
          throw new Error('Timed out waiting for queue to drain');
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
        stats = whatsAppQueue.getStats();
      }

      const duration = Date.now() - start;
      const conversationCount = await prisma.conversation.count({
        where: { customer: { phoneNumber: { startsWith: '+861500000' } } },
      });

      expect(stats.processed).toBeGreaterThanOrEqual(total);
      expect(stats.failed).toBe(0);
      expect(conversationCount).toBe(total);

      console.log(`Stress test completed: ${total} messages in ${duration}ms, ${stats.processed} processed, ${stats.failed} failed`);
    },
    300_000
  );
});
