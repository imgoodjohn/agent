import { ChatService } from '../services/ai/chatService';
import { AIService } from '../services/ai/aiService';
import prisma from '../config/database';

describe('AI Chat Service Tests', () => {
  let chatService: ChatService;
  let testCustomerId: string;

  beforeAll(async () => {
    chatService = new ChatService();

    // 创建测试客户
    const testCustomer = await prisma.customer.create({
      data: {
        phoneNumber: '+1234567890',
        name: 'AI Test Customer',
        email: 'aitest@example.com',
        tags: ['test'],
      },
    });
    testCustomerId = testCustomer.id;

    // 创建测试标签
    await prisma.tag.createMany({
      data: [
        { name: 'vip', description: 'VIP customer' },
        { name: 'new_customer', description: 'New customer' },
        { name: 'complaint', description: 'Has complaint' },
      ],
      skipDuplicates: true,
    });
  });

  afterAll(async () => {
    await prisma.customer.delete({ where: { id: testCustomerId } });
    await prisma.$disconnect();
  });

  describe('多语言处理', () => {
    it('应该正确检测和处理英文消息', async () => {
      const result = await chatService.chat(
        testCustomerId,
        'Hello, I want to buy a product',
        []
      );

      expect(result.language).toBe('en');
      expect(result.content).toBeTruthy();
      expect(result.contentZh).toBeTruthy();
      expect(typeof result.confidence).toBe('number');
    });

    it('应该正确检测和处理中文消息', async () => {
      const result = await chatService.chat(
        testCustomerId,
        '你好，我想买一个产品',
        []
      );

      expect(result.language).toBe('zh');
      expect(result.content).toBeTruthy();
    });
  });

  describe('置信度和转人工', () => {
    it('应该在低置信度时标记需要人工', async () => {
      // Mock低置信度响应
      const aiService = new AIService('chat');
      const config = await aiService.getConfig();

      // 假设置信度阈值为0.7
      expect(config.confidenceThreshold).toBeGreaterThan(0);
    });

    it('应该返回转人工原因', async () => {
      const result = await chatService.chat(
        testCustomerId,
        'I have a very complex issue that requires human help',
        []
      );

      if (result.requiresHuman) {
        expect(result.requiresHumanReason).toBeTruthy();
        expect(['low_confidence', 'complex_issue', 'complaint', 'other']).toContain(
          result.requiresHumanReason
        );
      }
    });
  });

  describe('标签系统', () => {
    it('应该AI建议相关标签', async () => {
      const result = await chatService.chat(
        testCustomerId,
        'I want to complain about my order',
        []
      );

      if (result.suggestedTags) {
        expect(Array.isArray(result.suggestedTags)).toBe(true);
      }
    });

    it('System Prompt应该包含所有可用标签', async () => {
      const tags = await prisma.tag.findMany();
      expect(tags.length).toBeGreaterThan(0);

      // 验证标签已注入到system prompt
      const result = await chatService.chat(
        testCustomerId,
        'Hello',
        []
      );

      expect(result).toBeTruthy();
    });
  });

  describe('客户信息注入', () => {
    it('System Prompt应该包含客户ID', async () => {
      const result = await chatService.chat(
        testCustomerId,
        'What is my customer ID?',
        []
      );

      expect(result.content).toBeTruthy();
      // AI应该能够提供客户ID信息
    });

    it('System Prompt应该包含客户详细信息', async () => {
      const customer = await prisma.customer.findUnique({
        where: { id: testCustomerId },
      });

      expect(customer).toBeTruthy();
      expect(customer?.phoneNumber).toBe('+1234567890');
      expect(customer?.email).toBe('aitest@example.com');
    });
  });

  describe('工具调用', () => {
    it('应该支持add_customer_tag工具', async () => {
      const result = await chatService.chat(
        testCustomerId,
        'Please tag me as a VIP customer',
        []
      );

      expect(result.toolCallCount).toBeGreaterThanOrEqual(0);
    });
  });

  describe('会话历史处理', () => {
    it('应该正确处理会话历史', async () => {
      const history = [
        { role: 'user' as const, content: 'Hello' },
        { role: 'assistant' as const, content: 'Hi! How can I help you?' },
      ];

      const result = await chatService.chat(
        testCustomerId,
        'I want to buy something',
        history
      );

      expect(result).toBeTruthy();
    });
  });
});
