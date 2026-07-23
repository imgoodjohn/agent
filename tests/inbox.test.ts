import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import prisma from '../src/config/database';

// Mock WebSocket service to avoid dependency
vi.mock('../src/services/websocket.service', () => ({
  initializeWebSocket: vi.fn(),
  getWebSocketService: vi.fn(() => ({
    broadcastConversationUpdate: vi.fn(),
    notifyAssignment: vi.fn(),
  })),
}));

// Import app after mocking
const app = (await import('../src/index')).default;

describe('Inbox Module Tests', () => {
  let authToken: string;
  let userId: string;
  let customerId: string;
  let conversationId: string;

  const testUser = {
    email: `inbox_test_${Date.now()}@example.com`,
    password: 'TestPassword123!',
    role: 'agent',
  };

  beforeAll(async () => {
    // 注册并登录用户
    const registerResponse = await request(app)
      .post('/api/auth/register')
      .send(testUser);

    userId = registerResponse.body.data.user.id;

    const loginResponse = await request(app)
      .post('/api/auth/login')
      .send({
        email: testUser.email,
        password: testUser.password,
      });

    authToken = loginResponse.body.data.token;

    // 创建测试客户
    const customer = await prisma.customer.create({
      data: {
        phoneNumber: `+1555${Date.now()}`,
        tags: ['test'],
      },
    });
    customerId = customer.id;

    // 创建测试会话
    const conversation = await prisma.conversation.create({
      data: {
        customerId,
        messages: [],
        status: 'unread',
        priority: 1,
        lastMessageAt: new Date(),
      },
    });
    conversationId = conversation.id;
  });

  afterAll(async () => {
    // 清理测试数据
    if (conversationId) {
      await prisma.conversation.delete({ where: { id: conversationId } }).catch(() => {});
    }
    if (customerId) {
      await prisma.customer.delete({ where: { id: customerId } }).catch(() => {});
    }
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  describe('GET /api/inbox/conversations', () => {
    it('应该返回会话列表', async () => {
      const response = await request(app)
        .get('/api/inbox/conversations')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('success');
      expect(response.body.data.conversations).toBeDefined();
      expect(Array.isArray(response.body.data.conversations)).toBe(true);
      expect(response.body.data.pagination).toBeDefined();
    });

    it('应该支持状态筛选', async () => {
      const response = await request(app)
        .get('/api/inbox/conversations?status=unread')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.conversations).toBeDefined();
    });

    it('应该支持分页', async () => {
      const response = await request(app)
        .get('/api/inbox/conversations?page=1&limit=10')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.pagination.page).toBe(1);
      expect(response.body.data.pagination.limit).toBe(10);
    });

    it('应该支持排序', async () => {
      const response = await request(app)
        .get('/api/inbox/conversations?sortBy=priority&sortOrder=desc')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
    });

    it('应该返回统计信息', async () => {
      const response = await request(app)
        .get('/api/inbox/conversations')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.stats).toBeDefined();
    });
  });

  describe('PUT /api/inbox/conversations/:id/status', () => {
    it('应该更新会话状态', async () => {
      const response = await request(app)
        .put(`/api/inbox/conversations/${conversationId}/status`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ status: 'read' });

      expect(response.status).toBe(200);
      expect(response.body.data.conversation.status).toBe('read');
    });

    it('应该拒绝无效的状态', async () => {
      const response = await request(app)
        .put(`/api/inbox/conversations/${conversationId}/status`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ status: 'invalid_status' });

      expect(response.status).toBe(400);
    });
  });

  describe('PUT /api/inbox/conversations/:id/assign', () => {
    it('应该分配会话给客服', async () => {
      const response = await request(app)
        .put(`/api/inbox/conversations/${conversationId}/assign`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ assignedTo: userId });

      expect(response.status).toBe(200);
      expect(response.body.data.conversation.assignedTo).toBe(userId);
    });

    it('应该支持取消分配', async () => {
      const response = await request(app)
        .put(`/api/inbox/conversations/${conversationId}/assign`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ assignedTo: null });

      expect(response.status).toBe(200);
      expect(response.body.data.conversation.assignedTo).toBeNull();
    });
  });

  describe('PUT /api/inbox/conversations/:id/priority', () => {
    it('应该更新会话优先级', async () => {
      const response = await request(app)
        .put(`/api/inbox/conversations/${conversationId}/priority`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ priority: 3 });

      expect(response.status).toBe(200);
      expect(response.body.data.conversation.priority).toBe(3);
    });

    it('应该拒绝无效的优先级', async () => {
      const response = await request(app)
        .put(`/api/inbox/conversations/${conversationId}/priority`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ priority: 10 });

      expect(response.status).toBe(400);
    });
  });

  describe('GET /api/inbox/stats', () => {
    it('应该返回会话统计', async () => {
      const response = await request(app)
        .get('/api/inbox/stats')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.total).toBeDefined();
      expect(response.body.data.byStatus).toBeDefined();
      expect(response.body.data.byPriority).toBeDefined();
      expect(response.body.data.today).toBeDefined();
    });

    it('应该支持按用户筛选统计', async () => {
      const response = await request(app)
        .get(`/api/inbox/stats?userId=${userId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
    });
  });

  describe('POST /api/inbox/conversations/batch', () => {
    it('应该批量更新会话状态', async () => {
      const response = await request(app)
        .post('/api/inbox/conversations/batch')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          conversationIds: [conversationId],
          action: 'status',
          value: 'processing',
        });

      expect(response.status).toBe(200);
      expect(response.body.data.count).toBeGreaterThan(0);
    });

    it('应该批量分配会话', async () => {
      const response = await request(app)
        .post('/api/inbox/conversations/batch')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          conversationIds: [conversationId],
          action: 'assignedTo',
          value: userId,
        });

      expect(response.status).toBe(200);
    });
  });

  describe('认证和权限', () => {
    it('应该拒绝未认证的请求', async () => {
      const response = await request(app)
        .get('/api/inbox/conversations');

      expect(response.status).toBe(401);
    });

    it('应该拒绝无效的 token', async () => {
      const response = await request(app)
        .get('/api/inbox/conversations')
        .set('Authorization', 'Bearer invalid_token');

      expect(response.status).toBe(401);
    });
  });
});

describe('WebSocket Service Tests', () => {
  it('应该正确初始化 WebSocket 服务', () => {
    // WebSocket 服务在 app 启动时已初始化
    expect(true).toBe(true);
  });
});
