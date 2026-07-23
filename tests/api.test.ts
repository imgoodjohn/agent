import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/index';
import prisma from '../src/config/database';

describe('API Integration Tests', () => {
  let authToken: string;
  let userId: string;
  let customerId: string;
  let conversationId: string;
  let productId: string;
  let orderId: string;

  const testUser = {
    email: `api_test_${Date.now()}@example.com`,
    password: 'TestPassword123!',
    role: 'admin',
  };

  beforeAll(async () => {
    // Register and login user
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

    // Create test customer
    const customer = await prisma.customer.create({
      data: {
        phoneNumber: `+1555${Date.now()}`,
        tags: ['test'],
      },
    });
    customerId = customer.id;
  });

  afterAll(async () => {
    // Clean up
    if (orderId) {
      await prisma.order.delete({ where: { id: orderId } }).catch(() => {});
    }
    if (conversationId) {
      await prisma.conversation.delete({ where: { id: conversationId } }).catch(() => {});
    }
    if (productId) {
      await prisma.product.delete({ where: { id: productId } }).catch(() => {});
    }
    if (customerId) {
      await prisma.customer.delete({ where: { id: customerId } }).catch(() => {});
    }
    if (userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  describe('Conversation API', () => {
    it('should create a new conversation', async () => {
      const response = await request(app)
        .post('/api/conversations')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          customerId,
          messages: [],
          context: { source: 'whatsapp' },
        });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('success');
      expect(response.body.data.conversation.id).toBeDefined();
      conversationId = response.body.data.conversation.id;
    });

    it('should get conversation by ID', async () => {
      const response = await request(app)
        .get(`/api/conversations/${conversationId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.conversation.id).toBe(conversationId);
    });

    it('should list conversations with pagination', async () => {
      const response = await request(app)
        .get('/api/conversations?page=1&limit=10')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.conversations).toBeDefined();
      expect(response.body.data.pagination).toBeDefined();
    });

    it('should require authentication', async () => {
      const response = await request(app).get('/api/conversations');
      expect(response.status).toBe(401);
    });
  });

  describe('Message API', () => {
    it('should send a message to conversation', async () => {
      const response = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          conversationId,
          content: 'Hello, this is a test message',
          sender: 'agent',
          tags: ['test'],
        });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('success');
      expect(response.body.data.message).toBeDefined();
      expect(response.body.data.message.content).toBe('Hello, this is a test message');
    });

    it('should fail with invalid conversation ID', async () => {
      const response = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          conversationId: '00000000-0000-0000-0000-000000000000',
          content: 'Test message',
          sender: 'agent',
        });

      expect(response.status).toBe(404);
    });
  });

  describe('Product API', () => {
    it('should create a new product', async () => {
      const response = await request(app)
        .post('/api/products')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          sku: `TEST-SKU-${Date.now()}`,
          name: 'Test Product',
          details: { price: 99.99, category: 'test' },
        });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('success');
      expect(response.body.data.product.id).toBeDefined();
      productId = response.body.data.product.id;
    });

    it('should search products', async () => {
      const response = await request(app)
        .get('/api/products/search?query=Test')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.products).toBeDefined();
      expect(Array.isArray(response.body.data.products)).toBe(true);
    });

    it('should get product by ID', async () => {
      const response = await request(app)
        .get(`/api/products/${productId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.product.id).toBe(productId);
    });
  });

  describe('Order API', () => {
    it('should create a new order', async () => {
      const response = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          customerId,
          productId,
          orderStatus: 'pending',
        });

      expect(response.status).toBe(201);
      expect(response.body.status).toBe('success');
      expect(response.body.data.order.id).toBeDefined();
      orderId = response.body.data.order.id;
    });

    it('should get order by ID', async () => {
      const response = await request(app)
        .get(`/api/orders/${orderId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.order.id).toBe(orderId);
      expect(response.body.data.order.customer).toBeDefined();
      expect(response.body.data.order.product).toBeDefined();
    });

    it('should list orders with pagination', async () => {
      const response = await request(app)
        .get('/api/orders?page=1&limit=10')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.orders).toBeDefined();
      expect(response.body.data.pagination).toBeDefined();
    });
  });

  describe('Config API (Admin Only)', () => {
    it('should allow admin to set credentials', async () => {
      const response = await request(app)
        .post('/api/config/credentials')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          openaiApiKey: 'sk-test-key-123456',
          openaiModel: 'gpt-4',
        });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('success');
    });

    it('should allow admin to get credentials (masked)', async () => {
      const response = await request(app)
        .get('/api/config/credentials')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.openaiApiKey).toContain('...');
    });
  });

  describe('Input Validation', () => {
    it('should reject invalid UUID formats', async () => {
      const response = await request(app)
        .get('/api/conversations/invalid-uuid')
        .set('Authorization', `Bearer ${authToken}`);

      expect(response.status).toBe(404);
    });

    it('should reject missing required fields', async () => {
      const response = await request(app)
        .post('/api/messages')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          conversationId,
          // Missing content and sender
        });

      expect(response.status).toBe(400);
    });

    it('should reject invalid email in registration', async () => {
      const response = await request(app)
        .post('/api/auth/register')
        .send({
          email: 'not-an-email',
          password: 'TestPassword123!',
        });

      expect(response.status).toBe(400);
    });
  });
});
