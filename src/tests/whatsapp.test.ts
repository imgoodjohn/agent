import request from 'supertest';
import app from '../index';
import prisma from '../config/database';

describe('WhatsApp Webhook Tests', () => {
  let testConfigId: string;

  beforeAll(async () => {
    // 创建测试配置
    const config = await prisma.integrationConfig.create({
      data: {
        whatsappVerifyToken: 'test_verify_token',
        whatsappAccessToken: 'test_access_token',
        whatsappPhoneNumberId: '123456789',
        isActive: true,
      },
    });
    testConfigId = config.id;
  });

  afterAll(async () => {
    // 清理测试数据
    await prisma.conversation.deleteMany({});
    await prisma.customer.deleteMany({ where: { phoneNumber: { startsWith: '+test' } } });
    await prisma.integrationConfig.delete({ where: { id: testConfigId } });
    await prisma.$disconnect();
  });

  describe('GET /api/whatsapp/webhook - 验证', () => {
    it('应该验证正确的token', async () => {
      const response = await request(app)
        .get('/api/whatsapp/webhook')
        .query({
          'hub.mode': 'subscribe',
          'hub.verify_token': 'test_verify_token',
          'hub.challenge': 'test_challenge',
        })
        .expect(200);

      expect(response.text).toBe('test_challenge');
    });

    it('应该拒绝错误的token', async () => {
      await request(app)
        .get('/api/whatsapp/webhook')
        .query({
          'hub.mode': 'subscribe',
          'hub.verify_token': 'wrong_token',
          'hub.challenge': 'test_challenge',
        })
        .expect(403);
    });
  });

  describe('POST /api/whatsapp/webhook - 接收消息', () => {
    it('应该自动创建新客户', async () => {
      const webhookPayload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: {
                  messages: [
                    {
                      from: '+test1234567890',
                      id: 'msg_id_1',
                      timestamp: String(Math.floor(Date.now() / 1000)),
                      type: 'text',
                      text: { body: 'Hello from new customer' },
                    },
                  ],
                  contacts: [
                    {
                      wa_id: '+test1234567890',
                      profile: { name: 'New Test Customer' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      };

      await request(app)
        .post('/api/whatsapp/webhook')
        .send(webhookPayload)
        .expect(200);

      // 验证客户已创建
      const customer = await prisma.customer.findUnique({
        where: { phoneNumber: '+test1234567890' },
      });

      expect(customer).toBeTruthy();
      expect(customer?.name).toBe('New Test Customer');
      expect(customer?.tags).toContain('whatsapp');
      expect(customer?.tags).toContain('new_customer');
    });

    it('新客户应该打上whatsapp和new_customer标签', async () => {
      const customer = await prisma.customer.findUnique({
        where: { phoneNumber: '+test1234567890' },
      });

      expect(customer?.tags).toEqual(['whatsapp', 'new_customer']);
    });

    it('现有客户不应该再打new_customer标签', async () => {
      // 创建现有客户
      await prisma.customer.create({
        data: {
          phoneNumber: '+test9876543210',
          name: 'Existing Customer',
          tags: ['existing'],
        },
      });

      const webhookPayload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: {
                  messages: [
                    {
                      from: '+test9876543210',
                      id: 'msg_id_2',
                      timestamp: String(Math.floor(Date.now() / 1000)),
                      type: 'text',
                      text: { body: 'Hello again' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      };

      await request(app)
        .post('/api/whatsapp/webhook')
        .send(webhookPayload)
        .expect(200);

      const customer = await prisma.customer.findUnique({
        where: { phoneNumber: '+test9876543210' },
      });

      expect(customer?.tags).toEqual(['existing']);
      expect(customer?.tags).not.toContain('new_customer');
    });

    it('应该在24小时内合并到同一会话', async () => {
      const phoneNumber = '+test1111111111';

      // 创建客户
      const customer = await prisma.customer.create({
        data: {
          phoneNumber,
          name: 'Test Customer for 24h',
        },
      });

      // 第一条消息
      const payload1 = {
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: {
                  messages: [
                    {
                      from: phoneNumber,
                      id: 'msg_1',
                      timestamp: String(Math.floor(Date.now() / 1000)),
                      type: 'text',
                      text: { body: 'First message' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      };

      await request(app).post('/api/whatsapp/webhook').send(payload1).expect(200);

      const conv1 = await prisma.conversation.findFirst({
        where: { customerId: customer.id },
      });

      expect(conv1).toBeTruthy();

      // 第二条消息（24小时内）
      const payload2 = {
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: {
                  messages: [
                    {
                      from: phoneNumber,
                      id: 'msg_2',
                      timestamp: String(Math.floor(Date.now() / 1000)),
                      type: 'text',
                      text: { body: 'Second message' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      };

      await request(app).post('/api/whatsapp/webhook').send(payload2).expect(200);

      const conversations = await prisma.conversation.findMany({
        where: { customerId: customer.id },
      });

      // 应该只有一个会话
      expect(conversations.length).toBe(1);
      expect((conversations[0].messages as any[]).length).toBe(2);
    });

    it('应该更新lastCustomerMessageAt字段', async () => {
      const phoneNumber = '+test2222222222';

      await prisma.customer.create({
        data: { phoneNumber, name: 'Test for timestamp' },
      });

      const payload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: {
                  messages: [
                    {
                      from: phoneNumber,
                      id: 'msg_timestamp',
                      timestamp: String(Math.floor(Date.now() / 1000)),
                      type: 'text',
                      text: { body: 'Test timestamp' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      };

      await request(app).post('/api/whatsapp/webhook').send(payload).expect(200);

      const conversation = await prisma.conversation.findFirst({
        where: { customer: { phoneNumber } },
      });

      expect(conversation?.lastCustomerMessageAt).toBeTruthy();
    });

    it('应该支持语音消息', async () => {
      const phoneNumber = '+test3333333333';

      await prisma.customer.create({
        data: { phoneNumber, name: 'Voice Test' },
      });

      const payload = {
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: {
                  messages: [
                    {
                      from: phoneNumber,
                      id: 'voice_msg',
                      timestamp: String(Math.floor(Date.now() / 1000)),
                      type: 'voice',
                      voice: {
                        id: 'voice_id_123',
                        mime_type: 'audio/ogg',
                      },
                    },
                  ],
                },
              },
            ],
          },
        ],
      };

      await request(app).post('/api/whatsapp/webhook').send(payload).expect(200);

      const conversation = await prisma.conversation.findFirst({
        where: { customer: { phoneNumber } },
      });

      const messages = conversation?.messages as any[];
      expect(messages[0].type).toBe('voice');
      expect(messages[0].metadata.audioId).toBe('voice_id_123');
    });
  });
});
