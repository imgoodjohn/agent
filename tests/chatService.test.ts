import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import prisma from '../src/config/database';
import { ChatService } from '../src/services/ai/chatService';

describe('ChatService prompt role ordering', () => {
  const chatService = new ChatService();
  const chatMock = vi.fn();
  const getConfigMock = vi.fn();

  beforeAll(async () => {
    await prisma.$connect();
    (chatService as any).chatService = {
      chat: chatMock,
      getConfig: getConfigMock,
      detectLanguage: vi.fn().mockResolvedValue('en'),
      translateText: vi.fn().mockResolvedValue({ translatedText: '你好' }),
    };
    getConfigMock.mockResolvedValue({
      waitForCustomerMaxSeconds: 10,
      confidenceThreshold: 0.7,
      userPrompt: '',
      modelName: 'gpt-4',
      apiKey: 'test',
      agentMode: 'unified',
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('should place one system message, one assistant context message, and user messages in order', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const customer = await prisma.customer.create({
      data: { phoneNumber: `+86138${suffix}`, name: 'Role Test' },
    });

    try {
      chatMock.mockResolvedValueOnce({
        content: JSON.stringify({
          message: 'Hello',
          message_zh: '你好',
          language: 'en',
          intent: 'greeting',
          confidence: 0.9,
          requires_human: false,
        }),
        tool_calls: undefined,
      });

      await chatService.processText(customer.id, 'Hello');

      expect(chatMock).toHaveBeenCalledTimes(1);
      const messages = chatMock.mock.calls[0][0];

      expect(messages[0].role).toBe('system');
      expect(messages[1].role).toBe('assistant');
      expect(messages[1].content).toContain('Internal request context');
      expect(messages[1].content).toContain('Customer name');
      expect(messages[1].content).not.toContain('Recent product interests');
      expect(messages[1].content).not.toContain('Email:');
      expect(messages[1].content).not.toContain('Customer tags:');
      expect(messages[1].content).not.toContain('Agent memory');

      const systemCount = messages.filter((m: any) => m.role === 'system').length;
      expect(systemCount).toBe(1);

      const assistantCount = messages.filter((m: any) => m.role === 'assistant').length;
      expect(assistantCount).toBe(1);

      const userMessages = messages.filter((m: any) => m.role === 'user');
      expect(userMessages.length).toBeGreaterThan(0);
      const lastUser = userMessages[userMessages.length - 1];
      const userText = Array.isArray(lastUser.content)
        ? lastUser.content.map((c: any) => c.text || c.content || '').join(' ')
        : String(lastUser.content || '');
      expect(userText).toContain('Hello');
    } finally {
      await prisma.customer.delete({ where: { id: customer.id } });
    }
  });

  it('should keep system first and preserve historical roles in long context', async () => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const customer = await prisma.customer.create({
      data: { phoneNumber: `+86138${suffix}`, name: 'Long Context' },
    });

    try {
      chatMock.mockResolvedValueOnce({
        content: JSON.stringify({
          message: 'Got it',
          message_zh: '知道了',
          language: 'en',
          intent: 'other',
          confidence: 0.9,
          requires_human: false,
        }),
        tool_calls: undefined,
      });

      const history = [
        { role: 'user', content: 'Question 1' },
        { role: 'assistant', content: 'Answer 1' },
        { role: 'user', content: 'Question 2' },
        { role: 'assistant', content: 'Answer 2' },
        { role: 'tool', content: 'tool result', tool_call_id: 't1' },
      ] as any[];

      await chatService.processText(customer.id, 'Final question', history);

      const messages = chatMock.mock.calls[chatMock.mock.calls.length - 1][0];

      expect(messages[0].role).toBe('system');
      expect(messages[1].role).toBe('assistant');

      const lastMessage = messages[messages.length - 1];
      expect(lastMessage.role).toBe('user');
      const lastText = Array.isArray(lastMessage.content)
        ? lastMessage.content.map((c: any) => c.text || c.content || '').join(' ')
        : String(lastMessage.content || '');
      expect(lastText).toContain('Final question');

      const middle = messages.slice(2, -1);
      expect(middle.every((m: any) => m.role === 'user' || m.role === 'assistant')).toBe(true);
      expect(middle[0].role).toBe('user');
      expect(middle[middle.length - 1].role).toBe('assistant');

      expect(messages.some((m: any) => m.role === 'tool')).toBe(false);
    } finally {
      await prisma.customer.delete({ where: { id: customer.id } });
    }
  });
});
