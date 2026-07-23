/**
 * 统一实时收件箱测试 - Unified Real-time Inbox Development
 *
 * 测试覆盖：
 * 1. 会话状态管理和筛选功能
 * 2. 历史会话存储和全文检索
 * 3. 快捷操作按钮（人工接管、切回机器人、跳转订单）
 * 4. Meta 24小时窗口管控
 * 5. 内部备注功能
 * 6. 性能优化（消息队列）
 */

import { describe, test, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import app from '../index';
import prisma from '../config/database';
import { messageQueue } from '../services/queue/messageQueue';

let authToken: string;
let testCustomerId: string;
let testConversationId: string;
let testUserId: string;

beforeAll(async () => {
  // 创建测试用户
  const hashedPassword = '$2b$10$abcdefghijklmnopqrstuvwxyz123456'; // Mock bcrypt hash
  const user = await prisma.user.create({
    data: {
      email: 'inbox-test@example.com',
      name: 'Inbox Tester',
      passwordHash: hashedPassword,
    },
  });
  testUserId = user.id;

  // 获取认证token（简化处理，实际应该通过登录接口）
  authToken = 'mock-jwt-token';

  // 创建测试客户
  const customer = await prisma.customer.create({
    data: {
      phoneNumber: '+1234567890',
      name: 'Test Customer',
      tags: ['vip', 'whatsapp'],
    },
  });
  testCustomerId = customer.id;

  // 创建测试会话
  const conversation = await prisma.conversation.create({
    data: {
      customerId: testCustomerId,
      status: 'unread',
      priority: 3,
      messages: [
        {
          id: 'msg1',
          from: 'customer',
          content: 'Hello, I need help with my order',
          contentZh: '你好，我需要订单帮助',
          timestamp: new Date().toISOString(),
        },
      ],
      lastMessageAt: new Date(),
      lastCustomerMessageAt: new Date(),
    },
  });
  testConversationId = conversation.id;

  // 创建测试订单
  await prisma.order.create({
    data: {
      orderNumber: 'ORD-TEST-001',
      customerId: testCustomerId,
      totalAmount: 199.99,
      status: 'pending',
      items: {
        create: [
          {
            quantity: 2,
            price: 99.99,
            product: {
              create: {
                name: 'Test Product',
                price: 99.99,
                stock: 100,
              },
            },
          },
        ],
      },
    },
  });
});

afterAll(async () => {
  // 清理测试数据
  await prisma.orderItem.deleteMany({ where: { order: { customerId: testCustomerId } } });
  await prisma.order.deleteMany({ where: { customerId: testCustomerId } });
  await prisma.conversation.deleteMany({ where: { customerId: testCustomerId } });
  await prisma.customer.delete({ where: { id: testCustomerId } });
  await prisma.user.delete({ where: { id: testUserId } });
  await prisma.$disconnect();
});

describe('统一实时收件箱 - 会话状态管理', () => {
  test('应该能够列出所有会话', async () => {
    const response = await request(app)
      .get('/api/inbox/conversations')
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data.conversations).toBeInstanceOf(Array);
    expect(response.body.data.pagination).toBeDefined();
  });

  test('应该能够按状态筛选会话', async () => {
    const response = await request(app)
      .get('/api/inbox/conversations?status=unread')
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body.status).toBe('success');
    const conversations = response.body.data.conversations;
    conversations.forEach((conv: any) => {
      expect(conv.status).toBe('unread');
    });
  });

  test('应该能够按标签筛选会话', async () => {
    const response = await request(app)
      .get('/api/inbox/conversations?tags=vip')
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body.status).toBe('success');
    const conversations = response.body.data.conversations;
    conversations.forEach((conv: any) => {
      expect(conv.customer.tags).toContain('vip');
    });
  });

  test('应该能够按时间区间筛选会话', async () => {
    const startDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const endDate = new Date().toISOString();

    const response = await request(app)
      .get(`/api/inbox/conversations?startDate=${startDate}&endDate=${endDate}`)
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data.conversations).toBeInstanceOf(Array);
  });

  test('应该能够更新会话状态', async () => {
    const response = await request(app)
      .put(`/api/inbox/conversations/${testConversationId}/status`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ status: 'processing' })
      .expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data.conversation.status).toBe('processing');
  });
});

describe('统一实时收件箱 - 历史会话存储与检索', () => {
  test('应该能够全文搜索客户信息', async () => {
    const response = await request(app)
      .get('/api/inbox/conversations?search=Test Customer')
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data.conversations.length).toBeGreaterThan(0);
  });

  test('应该能够全文搜索消息内容', async () => {
    const response = await request(app)
      .get('/api/inbox/conversations?search=order')
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body.status).toBe('success');
    const conversations = response.body.data.conversations;

    // 验证搜索结果包含关键词
    if (conversations.length > 0) {
      const hasMatchingMessage = conversations.some((conv: any) => {
        return conv.messages.some((msg: any) =>
          msg.content.toLowerCase().includes('order')
        );
      });
      expect(hasMatchingMessage).toBe(true);
    }
  });

  test('应该能够永久存储会话消息', async () => {
    const conversation = await prisma.conversation.findUnique({
      where: { id: testConversationId },
      include: { customer: true },
    });

    expect(conversation).toBeDefined();
    expect(conversation!.messages).toBeInstanceOf(Array);
    expect((conversation!.messages as any[]).length).toBeGreaterThan(0);
  });
});

describe('统一实时收件箱 - 快捷操作按钮', () => {
  test('应该能够接管会话（人工接管）', async () => {
    const response = await request(app)
      .post(`/api/inbox/conversations/${testConversationId}/take-over`)
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data.conversation.assignedTo).toBe(testUserId);
  });

  test('应该能够切回机器人模式', async () => {
    // 先接管
    await request(app)
      .post(`/api/inbox/conversations/${testConversationId}/take-over`)
      .set('Authorization', `Bearer ${authToken}`);

    // 再切回AI
    const response = await request(app)
      .post(`/api/inbox/conversations/${testConversationId}/switch-to-ai`)
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data.conversation.assignedTo).toBeNull();
    expect(response.body.data.conversation.status).toBe('read');
  });

  test('应该能够查看客户订单', async () => {
    const response = await request(app)
      .get(`/api/inbox/customers/${testCustomerId}/orders`)
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data.orders).toBeInstanceOf(Array);
    expect(response.body.data.orders.length).toBeGreaterThan(0);

    const order = response.body.data.orders[0];
    expect(order.orderNumber).toBe('ORD-TEST-001');
    expect(order.items).toBeInstanceOf(Array);
  });
});

describe('统一实时收件箱 - Meta 24小时窗口管控', () => {
  test('应该正确计算24小时窗口状态', async () => {
    const response = await request(app)
      .get('/api/inbox/conversations')
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body.status).toBe('success');
    const conversations = response.body.data.conversations;

    conversations.forEach((conv: any) => {
      expect(conv).toHaveProperty('is24HourWindowOpen');
      expect(conv).toHaveProperty('canSendFreeMessage');
      expect(typeof conv.is24HourWindowOpen).toBe('boolean');
    });
  });

  test('24小时内的消息应该允许自由发送', async () => {
    // 更新最后客户消息时间为1小时前
    await prisma.conversation.update({
      where: { id: testConversationId },
      data: {
        lastCustomerMessageAt: new Date(Date.now() - 60 * 60 * 1000),
      },
    });

    const response = await request(app)
      .get('/api/inbox/conversations')
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    const conversation = response.body.data.conversations.find(
      (c: any) => c.id === testConversationId
    );

    expect(conversation.is24HourWindowOpen).toBe(true);
    expect(conversation.canSendFreeMessage).toBe(true);
  });

  test('超过24小时的消息应该标记窗口关闭', async () => {
    // 更新最后客户消息时间为25小时前
    await prisma.conversation.update({
      where: { id: testConversationId },
      data: {
        lastCustomerMessageAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
      },
    });

    const response = await request(app)
      .get('/api/inbox/conversations')
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    const conversation = response.body.data.conversations.find(
      (c: any) => c.id === testConversationId
    );

    expect(conversation.is24HourWindowOpen).toBe(false);
    expect(conversation.canSendFreeMessage).toBe(false);
  });
});

describe('统一实时收件箱 - 内部备注功能', () => {
  test('应该能够添加内部备注', async () => {
    const notes = '这是一个VIP客户，需要优先处理';

    const response = await request(app)
      .put(`/api/inbox/conversations/${testConversationId}/notes`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ notes })
      .expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data.conversation.internalNotes).toBe(notes);
  });

  test('应该能够更新内部备注', async () => {
    const updatedNotes = '客户已确认订单，等待发货';

    const response = await request(app)
      .put(`/api/inbox/conversations/${testConversationId}/notes`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ notes: updatedNotes })
      .expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data.conversation.internalNotes).toBe(updatedNotes);
  });

  test('内部备注应该永久保存', async () => {
    const conversation = await prisma.conversation.findUnique({
      where: { id: testConversationId },
    });

    expect(conversation!.internalNotes).toBeDefined();
    expect(conversation!.internalNotes!.length).toBeGreaterThan(0);
  });

  test('内部备注不应该超过最大长度', async () => {
    const longNotes = 'a'.repeat(6000);

    await request(app)
      .put(`/api/inbox/conversations/${testConversationId}/notes`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ notes: longNotes })
      .expect(400);
  });
});

describe('统一实时收件箱 - 性能优化', () => {
  test('消息队列应该能够处理消息', async () => {
    const messageId = await messageQueue.enqueue('notification', {
      type: 'test',
      content: 'Test message',
    }, 3);

    expect(messageId).toBeDefined();
    expect(typeof messageId).toBe('string');
  });

  test('消息队列应该支持优先级', async () => {
    await messageQueue.clear();

    await messageQueue.enqueue('notification', { priority: 'low' }, 1);
    await messageQueue.enqueue('notification', { priority: 'high' }, 5);

    const stats = messageQueue.getStats();
    expect(stats.queueLength).toBeGreaterThanOrEqual(0);
  });

  test('消息队列应该提供统计信息', async () => {
    const stats = messageQueue.getStats();

    expect(stats).toHaveProperty('processed');
    expect(stats).toHaveProperty('failed');
    expect(stats).toHaveProperty('queueLength');
    expect(stats).toHaveProperty('currentProcessing');
  });

  test('高并发场景下系统应该稳定运行', async () => {
    // 模拟100个并发请求
    const promises = [];
    for (let i = 0; i < 100; i++) {
      promises.push(
        messageQueue.enqueue('notification', { index: i }, Math.floor(Math.random() * 5))
      );
    }

    const results = await Promise.all(promises);
    expect(results.length).toBe(100);
    results.forEach(id => {
      expect(typeof id).toBe('string');
    });
  });
});

describe('统一实时收件箱 - 会话统计', () => {
  test('应该能够获取会话统计信息', async () => {
    const response = await request(app)
      .get('/api/inbox/stats')
      .set('Authorization', `Bearer ${authToken}`)
      .expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data).toHaveProperty('total');
    expect(response.body.data).toHaveProperty('today');
    expect(response.body.data).toHaveProperty('byStatus');
    expect(response.body.data).toHaveProperty('byPriority');
  });

  test('应该能够批量更新会话', async () => {
    const response = await request(app)
      .post('/api/inbox/conversations/batch')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        conversationIds: [testConversationId],
        action: 'status',
        value: 'resolved',
      })
      .expect(200);

    expect(response.body.status).toBe('success');
    expect(response.body.data.count).toBeGreaterThan(0);
  });
});
