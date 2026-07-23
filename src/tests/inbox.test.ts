import request from 'supertest';
import app from '../index';
import prisma from '../config/database';
import jwt from 'jsonwebtoken';

describe('Inbox API Tests', () => {
  let authToken: string;
  let testUserId: string;
  let testCustomerId: string;
  let testConversationId: string;

  beforeAll(async () => {
    // 创建测试用户
    const testUser = await prisma.user.create({
      data: {
        email: 'test@example.com',
        passwordHash: 'hashed_password',
        role: 'agent',
        name: 'Test Agent',
      },
    });
    testUserId = testUser.id;

    // 生成测试token
    authToken = jwt.sign(
      { userId: testUser.id, email: testUser.email },
      process.env.JWT_SECRET || 'test-secret',
      { expiresIn: '1h' }
    );

    // 创建测试客户
    const testCustomer = await prisma.customer.create({
      data: {
        phoneNumber: '+1234567890',
        name: 'Test Customer',
        tags: ['test', 'vip'],
      },
    });
    testCustomerId = testCustomer.id;

    // 创建测试会话
    const testConversation = await prisma.conversation.create({
      data: {
        customerId: testCustomer.id,
        messages: [
          {
            id: 'msg1',
            from: 'customer',
            content: 'Hello',
            timestamp: new Date().toISOString(),
          },
        ],
        status: 'unread',
        lastMessageAt: new Date(),
        lastCustomerMessageAt: new Date(),
      },
    });
    testConversationId = testConversation.id;
  });

  afterAll(async () => {
    // 清理测试数据
    await prisma.conversation.deleteMany({ where: { customerId: testCustomerId } });
    await prisma.customer.delete({ where: { id: testCustomerId } });
    await prisma.user.delete({ where: { id: testUserId } });
    await prisma.$disconnect();
  });

  describe('GET /api/inbox/conversations', () => {
    it('应该返回会话列表（带24小时窗口状态）', async () => {
      const response = await request(app)
        .get('/api/inbox/conversations')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.status).toBe('success');
      expect(response.body.data.conversations).toBeInstanceOf(Array);
      expect(response.body.data.conversations.length).toBeGreaterThan(0);

      // 验证24小时窗口状态
      const conv = response.body.data.conversations[0];
      expect(conv).toHaveProperty('is24HourWindowOpen');
      expect(conv).toHaveProperty('canSendFreeMessage');
      expect(typeof conv.is24HourWindowOpen).toBe('boolean');
    });

    it('应该支持按状态筛选', async () => {
      const response = await request(app)
        .get('/api/inbox/conversations?status=unread')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.data.conversations.every((c: any) => c.status === 'unread')).toBe(true);
    });

    it('应该支持按标签筛选', async () => {
      const response = await request(app)
        .get('/api/inbox/conversations?tags=vip')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.status).toBe('success');
    });

    it('应该支持全文搜索', async () => {
      const response = await request(app)
        .get('/api/inbox/conversations?search=Test')
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.status).toBe('success');
    });

    it('应该支持时间区间筛选', async () => {
      const startDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const endDate = new Date().toISOString();

      const response = await request(app)
        .get(`/api/inbox/conversations?startDate=${startDate}&endDate=${endDate}`)
        .set('Authorization', `Bearer ${authToken}`)
        .expect(200);

      expect(response.body.status).toBe('success');
    });
  });

  describe('PUT /api/inbox/conversations/:id/notes', () => {
    it('应该成功更新内部备注', async () => {
      const response = await request(app)
        .put(`/api/inbox/conversations/${testConversationId}/notes`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ notes: 'This is a test note' })
        .expect(200);

      expect(response.body.status).toBe('success');
      expect(response.body.data.conversation.internalNotes).toBe('This is a test note');
    });

    it('应该拒绝过长的备注', async () => {
      const longNote = 'a'.repeat(5001);
      const response = await request(app)
        .put(`/api/inbox/conversations/${testConversationId}/notes`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ notes: longNote })
        .expect(400);

      expect(response.body.status).toBe('error');
    });
  });

  describe('PUT /api/inbox/conversations/:id/status', () => {
    it('应该成功更新会话状态', async () => {
      const response = await request(app)
        .put(`/api/inbox/conversations/${testConversationId}/status`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ status: 'processing' })
        .expect(200);

      expect(response.body.status).toBe('success');
      expect(response.body.data.conversation.status).toBe('processing');
    });

    it('应该拒绝无效状态', async () => {
      const response = await request(app)
        .put(`/api/inbox/conversations/${testConversationId}/status`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ status: 'invalid_status' })
        .expect(400);

      expect(response.body.status).toBe('error');
    });
  });

  describe('未认证访问保护', () => {
    it('应该拒绝无token的请求', async () => {
      await request(app)
        .get('/api/inbox/conversations')
        .expect(401);
    });

    it('应该拒绝无效token', async () => {
      await request(app)
        .get('/api/inbox/conversations')
        .set('Authorization', 'Bearer invalid_token')
        .expect(401);
    });
  });
});
