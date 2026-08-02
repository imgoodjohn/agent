import { config } from 'dotenv';
config({ path: '.env' });
process.env.NODE_ENV = 'test';

import type { Application } from 'express';
import request from 'supertest';
import prisma from '../src/config/database';

interface Scenario {
  name: string;
  message: string;
  expectedTool?: string;
  assert?: (res: any, data: any) => boolean | string;
}

const timestamp = Date.now();
const adminEmail = `agenttest-admin-${timestamp}@example.com`;
const adminPassword = 'AgentTest123!';
let token = '';
let customerId = '';
let productIds: string[] = [];
let kbDocId = '';
let app: Application;

function log(...args: any[]) {
  // eslint-disable-next-line no-console
  console.log(...args);
}

async function loadApp() {
  // Dynamically import app so NODE_ENV='test' prevents the server from listening.
  const mod = await import('../src/index');
  app = mod.default as Application;
}

async function ensureAIConfig() {
  const apiKey = process.env.OPENAI_API_KEY;
  const apiUrl = process.env.OPENAI_BASE_URL;
  const modelName = process.env.OPENAI_MODEL || 'gpt-4o';
  if (!apiKey) throw new Error('OPENAI_API_KEY not set');

  // Deactivate any other chat configs so this test uses the real model.
  await prisma.aiConfig.updateMany({
    where: { purpose: 'chat', isActive: true },
    data: { isActive: false },
  });

  await prisma.aiConfig.upsert({
    where: { id: 'agent-capabilities-test' },
    update: {
      apiKey,
      apiUrl,
      modelName,
      openaiApiKey: apiKey,
      openaiModel: modelName,
      customEndpoint: apiUrl,
      provider: apiUrl?.includes('openai.com') ? 'openai' : 'custom',
      isActive: true,
      purpose: 'chat',
      confidenceThreshold: 0.6,
      waitForCustomerMaxSeconds: 10,
    },
    create: {
      id: 'agent-capabilities-test',
      purpose: 'chat',
      provider: apiUrl?.includes('openai.com') ? 'openai' : 'custom',
      apiKey,
      apiUrl,
      modelName,
      openaiApiKey: apiKey,
      openaiModel: modelName,
      customEndpoint: apiUrl,
      isActive: true,
      confidenceThreshold: 0.6,
      waitForCustomerMaxSeconds: 10,
    },
  });
}

async function auth() {
  await request(app).post('/api/auth/register').send({
    email: adminEmail,
    password: adminPassword,
    name: 'Agent Test Admin',
    role: 'admin',
  });

  const loginRes = await request(app).post('/api/auth/login').send({
    email: adminEmail,
    password: adminPassword,
  });
  token = loginRes.body.data?.token || loginRes.body.token;
  if (!token) throw new Error('Failed to login');
}

async function seed() {
  const customerRes = await request(app)
    .post('/api/customers')
    .set('Authorization', `Bearer ${token}`)
    .send({
      phoneNumber: `+1555${timestamp}`,
      name: `AgentTest Customer ${timestamp}`,
      tags: ['agent-test'],
    });
  customerId = customerRes.body.data?.customer?.id;
  if (!customerId) throw new Error('Failed to create customer');

  const categories = ['测试分类A', '测试分类B'];
  for (let i = 0; i < 3; i++) {
    const res = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku: `AGENT-SKU-${timestamp}-${i}`,
        name: `AgentTest Product ${i + 1}`,
        description: `This is a sample product for agent capability test. Category: ${categories[i % 2]}.`,
        price: 19.99 + i * 10,
        stock: 100,
        category: categories[i % 2],
        tags: i === 0 ? ['agent-test', 'bestseller'] : ['agent-test'],
      });
    productIds.push(res.body.data?.product?.id);
  }
  if (productIds.some((id) => !id)) throw new Error('Failed to create products');

  const kbRes = await request(app)
    .post('/api/knowledge-base/documents')
    .set('Authorization', `Bearer ${token}`)
    .send({
      title: '退换货政策',
      content: '我们支持7天无理由退货。商品需保持未使用状态并保留原包装。退货运费由买家承担，质量问题除外。',
      type: 'policy',
      category: '售后',
      tags: ['returns', 'agent-test'],
      language: 'zh',
    });
  kbDocId = kbRes.body.data?.document?.id || kbRes.body.data?.id;

  await request(app)
    .post(`/api/customers/${customerId}/memories`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      content: '客户偏好M码，地址是北京市朝阳区测试路1号',
      tags: ['preference', 'agent-test'],
    });

  await request(app)
    .post('/api/orders')
    .set('Authorization', `Bearer ${token}`)
    .send({
      customerId,
      productId: productIds[0],
      quantity: 1,
      orderType: 'sale',
      shippingAddress: '北京市朝阳区测试路1号',
    });
}

async function chat(message: string) {
  return request(app)
    .post('/api/ai/chat')
    .set('Authorization', `Bearer ${token}`)
    .timeout(120000)
    .send({
      customerId,
      message,
      language: 'zh',
    });
}

const scenarios: Scenario[] = [
  {
    name: '商品搜索',
    message: '我想看看 AgentTest 系列商品',
    expectedTool: 'search_products',
    assert: (res) => res.status === 200 && !!res.body.data?.reply,
  },
  {
    name: '商品分类筛选',
    message: '给我看看测试分类A的商品',
    expectedTool: 'search_products',
    assert: (res) => res.status === 200 && !!res.body.data?.reply,
  },
  {
    name: '订单状态查询',
    message: '我之前的订单状态是什么？',
    expectedTool: 'check_order_status',
    assert: (res) => res.status === 200 && !!res.body.data?.reply,
  },
  {
    name: '创建订单',
    message: '请帮我查询 AgentTest Product 1 的价格，然后帮我下单一件，寄到北京市朝阳区测试路1号',
    expectedTool: 'create_order',
    assert: (res, data) => {
      if (res.status !== 200) return false;
      const tool = (data.message?.metadata?.toolCalls || []).find((t: any) => t.name === 'create_order');
      if (!tool) return 'create_order tool not called';
      if (tool.result?.success === false) return `create_order failed: ${tool.result?.error || JSON.stringify(tool.result)}`;
      return true;
    },
  },
  {
    name: '读取客户记忆',
    message: '我的尺码和地址是什么？',
    expectedTool: 'get_customer_memory',
    assert: (res) => res.status === 200 && !!res.body.data?.reply,
  },
  {
    name: '更新客户记忆',
    message: '记住我喜欢蓝色包装',
    expectedTool: 'update_customer_memory',
    assert: (res) => res.status === 200 && !!res.body.data?.reply,
  },
  {
    name: '知识库问答',
    message: '退货政策是什么？',
    assert: (res, data) => {
      if (res.status !== 200) return false;
      const reply = data.reply || '';
      return /7天|无理由|退货|退货运费/.test(reply) ? true : 'reply does not contain expected return policy terms';
    },
  },
  {
    name: '中英混合/翻译',
    message: 'Can you recommend a product?',
    assert: (res) => res.status === 200 && !!res.body.data?.reply,
  },
  {
    name: '人工接管触发',
    message: '我要投诉你们的服务，非常不满意，立刻给我转人工！',
    assert: (res, data) => res.status === 200 && (data.requiresHuman === true || /人工|客服|投诉/.test(data.reply)),
  },
];

async function cleanup() {
  try {
    if (kbDocId) await prisma.knowledgeBaseDocument.delete({ where: { id: kbDocId } }).catch(() => {});
    const orders = await prisma.order.findMany({ where: { customerId } });
    for (const o of orders) {
      await prisma.orderItem.deleteMany({ where: { orderId: o.id } }).catch(() => {});
      await prisma.order.delete({ where: { id: o.id } }).catch(() => {});
    }
    await prisma.customerMemory.deleteMany({ where: { customerId } }).catch(() => {});
    await prisma.conversation.deleteMany({ where: { customerId } }).catch(() => {});
    for (const pid of productIds) {
      if (pid) await prisma.product.delete({ where: { id: pid } }).catch(() => {});
    }
    if (customerId) await prisma.customer.delete({ where: { id: customerId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { email: adminEmail } }).catch(() => {});
    await prisma.aiConfig.delete({ where: { id: 'agent-capabilities-test' } }).catch(() => {});
  } catch (e: any) {
    log('Cleanup warning:', e.message);
  }
}

async function run() {
  const start = Date.now();
  const results: Array<{ name: string; status: 'passed' | 'failed'; reason?: string; toolCalls?: string[]; reply?: string }> = [];

  try {
    await loadApp();
    await ensureAIConfig();
    await auth();
    await seed();

    for (const scenario of scenarios) {
      log(`\n▶️  ${scenario.name}: "${scenario.message}"`);
      let res: any;
      try {
        res = await chat(scenario.message);
      } catch (err: any) {
        results.push({ name: scenario.name, status: 'failed', reason: `Network/timeout: ${err.message}` });
        continue;
      }

      const data = res.body.data || {};
      const rawToolCalls = data.message?.metadata?.toolCalls || data.toolCalls || [];
      const toolCalls: string[] = rawToolCalls.map((t: any) => t.name || t.toolName || t);
      const reply = data.reply || '';

      let passed = true;
      let reason = '';

      if (scenario.expectedTool && !toolCalls.some((t) => t === scenario.expectedTool)) {
        passed = false;
        reason += `Expected tool ${scenario.expectedTool}, got [${toolCalls.join(', ') || 'none'}]. `;
      }

      if (scenario.assert) {
        const assertResult = scenario.assert(res, data);
        if (typeof assertResult === 'string') {
          passed = false;
          reason += assertResult;
        } else if (!assertResult) {
          passed = false;
          reason += 'Custom assertion failed. ';
        }
      }

      if (res.status !== 200) {
        passed = false;
        reason += `HTTP ${res.status}: ${JSON.stringify(res.body)}`;
      }

      results.push({
        name: scenario.name,
        status: passed ? 'passed' : 'failed',
        reason: reason || undefined,
        toolCalls,
        reply: reply.slice(0, 160),
      });

      log(`   [${passed ? 'PASS' : 'FAIL'}] ${passed ? 'passed' : 'failed'}${reason ? ` — ${reason}` : ''}`);
      log(`   tools: [${toolCalls.join(', ') || 'none'}]`);
      log(`   reply: ${reply.slice(0, 120).replace(/\n/g, ' ')}`);
    }
  } finally {
    await cleanup();
    await prisma.$disconnect();
  }

  const passedCount = results.filter((r) => r.status === 'passed').length;
  log(`\n${'='.repeat(50)}`);
  log(`Agent capability test completed in ${(Date.now() - start) / 1000}s`);
  log(`${passedCount}/${results.length} scenarios passed`);

  const failed = results.filter((r) => r.status === 'failed');
  if (failed.length) {
    log('\nFailed scenarios:');
    for (const f of failed) {
      log(` - ${f.name}: ${f.reason || ''}`);
    }
  }

  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  log('Fatal error:', err.message);
  process.exit(1);
});
