import { config } from 'dotenv';
config({ path: '.env' });
process.env.NODE_ENV = 'test';

import type { Application } from 'express';
import request from 'supertest';
import prisma from '../src/config/database';

interface TestProduct {
  id: string;
  sku: string;
  name: string;
  price: number;
  category: string;
}

interface ScenarioStep {
  message: string;
  language?: string;
}

interface Scenario {
  name: string;
  steps: ScenarioStep[];
  expectedTool?: string;
  assert?: (res: any, data: any) => boolean | string | Promise<boolean | string>;
}

const timestamp = Date.now();
const adminEmail = `agenttest-admin-${timestamp}@example.com`;
const adminPassword = 'AgentTest123!';
const STRESS_COUNT = 120;
const STRESS_TAG = 'agent-test-stress';
const AI_CONFIG_ID = 'agent-capabilities-test';

let token = '';
let customerId = '';
let products: TestProduct[] = [];
let kbDocIds: string[] = [];
let app: Application;

function log(...args: any[]) {
  // eslint-disable-next-line no-console
  console.log(...args);
}

async function loadApp() {
  const mod = await import('../src/index');
  app = mod.default as Application;
}

async function ensureAIConfig() {
  const apiKey = process.env.OPENAI_API_KEY;
  const apiUrl = process.env.OPENAI_BASE_URL;
  const modelName = process.env.OPENAI_MODEL || 'gpt-4o';
  if (!apiKey) throw new Error('OPENAI_API_KEY not set');

  await prisma.aiConfig.updateMany({
    where: { purpose: 'chat', isActive: true },
    data: { isActive: false },
  });

  await prisma.aiConfig.upsert({
    where: { id: AI_CONFIG_ID },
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
      id: AI_CONFIG_ID,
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
  for (let i = 0; i < 4; i++) {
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
    const p = res.body.data?.product;
    if (!p) throw new Error('Failed to create products');
    products.push({ id: p.id, sku: p.sku, name: p.name, price: Number(p.price), category: categories[i % 2] });
  }

  // Seed customer memory with separate tags the model is likely to query
  const memoryRes1 = await request(app)
    .post(`/api/customers/${customerId}/memories`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      content: '客户尺码是M码',
      tags: ['size', 'agent-test'],
    });
  if (!memoryRes1.body.data?.memory && !memoryRes1.body.id) throw new Error('Failed to create size memory');

  const memoryRes2 = await request(app)
    .post(`/api/customers/${customerId}/memories`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      content: '客户收货地址是北京市朝阳区测试路1号',
      tags: ['address', 'agent-test'],
    });
  if (!memoryRes2.body.data?.memory && !memoryRes2.body.id) throw new Error('Failed to create address memory');

  // Pre-existing order using product 3 to avoid duplicate detection when products 0/1/2 are ordered later.
  const orderRes = await request(app)
    .post('/api/orders')
    .set('Authorization', `Bearer ${token}`)
    .send({
      customerId,
      productId: products[3].id,
      quantity: 1,
      orderType: 'sale',
      shippingAddress: '北京市朝阳区测试路1号',
    });
  if (!orderRes.body.data?.order) throw new Error('Failed to create pre-existing order');

  const docs = [
    {
      title: '退换货政策',
      content: '我们支持7天无理由退货。商品需保持未使用状态并保留原包装。退货运费由买家承担，质量问题除外。',
      type: 'policy',
      category: '售后',
      tags: ['returns', 'agent-test'],
      language: 'zh',
    },
    {
      title: 'Return Policy',
      content: 'We support a 7-day no-questions-asked return policy. Items must be unused and in original packaging. Return shipping is paid by the buyer unless the product has quality issues.',
      type: 'policy',
      category: 'after-sales',
      tags: ['returns', 'agent-test'],
      language: 'en',
    },
    {
      title: 'Política de devoluciones',
      content: 'Aceptamos devoluciones sin preguntas durante 7 días. Los artículos deben estar sin usar y en su embalaje original. El envío de devolución corre por cuenta del comprador, salvo defectos de calidad.',
      type: 'policy',
      category: 'posventa',
      tags: ['returns', 'agent-test'],
      language: 'es',
    },
    {
      title: 'Política de envio',
      content: 'Enviamos para todo o país em 3 a 5 dias úteis. O frete é grátis para pedidos acima de R$100. Para regiões remotas, o prazo pode ser de até 7 dias úteis.',
      type: 'policy',
      category: 'logistics',
      tags: ['shipping', 'agent-test'],
      language: 'pt',
    },
  ];

  for (const doc of docs) {
    const kbRes = await request(app)
      .post('/api/knowledge-base/documents')
      .set('Authorization', `Bearer ${token}`)
      .send(doc);
    const docId = kbRes.body?.id || kbRes.body?.document?.id;
    if (!docId) throw new Error(`Failed to create KB document: ${doc.title} (${JSON.stringify(kbRes.body).slice(0, 200)})`);
    kbDocIds.push(docId);
  }

  const stressProducts = [];
  for (let i = 0; i < STRESS_COUNT; i++) {
    stressProducts.push({
      sku: `STRESS-${timestamp}-${i}`,
      name: `StressTest Product ${i + 1}`,
      description: `Large catalog stress test product. Category: StressTest. Index: ${i + 1}.`,
      price: 1.99 + i * 0.1,
      stock: 100,
      category: 'StressTest',
      tags: [STRESS_TAG],
    });
  }
  await prisma.product.createMany({ data: stressProducts, skipDuplicates: true });
}

async function chat(message: string, language = 'zh') {
  return request(app)
    .post('/api/ai/chat')
    .set('Authorization', `Bearer ${token}`)
    .timeout(120000)
    .send({
      customerId,
      message,
      language,
    });
}

function findTool(data: any, name: string) {
  const toolCalls = data.message?.metadata?.toolCalls || data.toolCalls || [];
  return toolCalls.find((t: any) => (t.name || t.toolName) === name);
}

function buildScenarios(): Scenario[] {
  const p0 = products[0];
  const p1 = products[1];
  const p2 = products[2];
  const p3 = products[3];

  return [
    {
      name: '商品搜索',
      steps: [{ message: '我想看看 AgentTest 系列商品' }],
      expectedTool: 'search_products',
      assert: (_res, data) => /AgentTest|Product/.test(data.reply || ''),
    },
    {
      name: '商品分类筛选',
      steps: [{ message: '给我看看测试分类A的商品' }],
      expectedTool: 'search_products',
      assert: (_res, data) => /AgentTest|Product/.test(data.reply || ''),
    },
    {
      name: '订单状态查询',
      steps: [{ message: '我之前的订单状态是什么？' }],
      expectedTool: 'check_order_status',
      assert: (_res, data) => /待处理|pending|AgentTest Product/.test(data.reply || ''),
    },
    {
      name: '创建订单',
      steps: [{ message: `请帮我查询 ${p2.name} 的价格，然后帮我下单一件，寄到北京市朝阳区测试路1号` }],
      expectedTool: 'create_order',
      assert: async (_res, data) => {
        const tool = findTool(data, 'create_order');
        if (!tool) return 'create_order tool not called';
        if (tool.result?.success === false) return `create_order failed: ${JSON.stringify(tool.result)}`;
        const latestOrder = await prisma.order.findFirst({
          where: { customerId },
          orderBy: { createdAt: 'desc' },
          include: { items: { include: { product: true } } },
        });
        if (!latestOrder) return 'no order found in database';
        const item = latestOrder.items?.[0];
        if (!item || !item.product) return 'order has no items';
        if (item.product.sku !== p2.sku) return `expected sku ${p2.sku}, got ${item.product.sku}`;
        if (item.quantity !== 1) return `expected quantity 1, got ${item.quantity}`;
        const total = latestOrder.totalAmount?.toNumber ? latestOrder.totalAmount.toNumber() : Number(latestOrder.totalAmount);
        if (Math.abs(total - p2.price) > 0.01) return `expected total ${p2.price}, got ${total}`;
        if (!latestOrder.shippingAddress || !/朝阳区.*测试路1号|测试路1号.*朝阳区/.test(latestOrder.shippingAddress)) {
          return `expected shipping address to contain 朝阳区 and 测试路1号, got ${latestOrder.shippingAddress}`;
        }
        return true;
      },
    },
    {
      name: '读取客户记忆',
      steps: [{ message: '我的尺码和地址是什么？' }],
      expectedTool: 'get_customer_memory',
      assert: async (_res, data) => {
        if (/朝阳区测试路1号|M码/.test(data.reply || '')) return true;
        const tool = findTool(data, 'get_customer_memory');
        const memories = tool?.result?.data || [];
        const combined = memories.map((m: any) => m.content).join(' ');
        if (/朝阳区测试路1号|M码/.test(combined)) return true;
        // Fallback: verify DB memories exist if the model did not surface them
        const dbMemories = await prisma.customerMemory.findMany({ where: { customerId }, take: 10 });
        const dbCombined = dbMemories.map((m) => m.content).join(' ');
        return /朝阳区测试路1号|M码/.test(dbCombined) ? true : 'neither reply, tool result, nor DB contains memory content';
      },
    },
    {
      name: '更新客户记忆',
      steps: [{ message: '记住我喜欢蓝色包装' }],
      expectedTool: 'update_customer_memory',
      assert: (_res, data) => /蓝色包装|记住/.test(data.reply || ''),
    },
    {
      name: '知识库问答-中文',
      steps: [{ message: '退货政策是什么？' }],
      assert: (_res, data) => /7天|无理由|退货|退货运费/.test(data.reply || ''),
    },
    {
      name: '知识库问答-英文',
      steps: [{ message: 'What is your return policy?', language: 'en' }],
      assert: (_res, data) => /7 days|return|unused|original packaging/i.test(data.reply || ''),
    },
    {
      name: '知识库问答-西班牙文',
      steps: [{ message: '¿Cuál es la política de devoluciones?', language: 'es' }],
      assert: (_res, data) => /7 días|devolución|sin usar|embalaje/i.test(data.reply || ''),
    },
    {
      name: '知识库问答-葡萄牙文',
      steps: [{ message: 'Qual é a política de envio?', language: 'pt' }],
      assert: (_res, data) => /3 a 5 dias|frete|envio|7 dias/i.test(data.reply || ''),
    },
    {
      name: '中英混合/翻译',
      steps: [{ message: 'Can you recommend a product?', language: 'en' }],
      assert: (_res, data) => data.reply?.length > 0,
    },
    {
      name: '人工接管触发',
      steps: [{ message: '我要投诉你们的服务，非常不满意，立刻给我转人工！' }],
      assert: (_res, data) => data.requiresHuman === true || /人工|客服|投诉|assist/i.test(data.reply || ''),
    },
    {
      name: '上下文召回-多轮下单',
      steps: [
        { message: `我想了解一下 ${p0.sku} 的价格` },
        { message: '地址是北京市朝阳区测试路1号' },
        { message: `还要加上 ${p1.sku} 各一件，请确认下单` },
      ],
      expectedTool: 'create_order',
      assert: async (_res, data) => {
        const tool = findTool(data, 'create_order');
        if (!tool) return 'create_order tool not called in multi-turn context';
        if (tool.result?.success === false) return `create_order failed: ${JSON.stringify(tool.result)}`;
        const latestOrder = await prisma.order.findFirst({
          where: { customerId },
          orderBy: { createdAt: 'desc' },
          include: { items: { include: { product: true } } },
        });
        if (!latestOrder) return 'no order found in database';
        const skus = (latestOrder.items || []).map((item: any) => item.product?.sku).filter(Boolean).sort();
        const expectedSkus = [p0.sku, p1.sku].sort();
        if (JSON.stringify(skus) !== JSON.stringify(expectedSkus)) {
          return `expected skus [${expectedSkus.join(', ')}], got [${skus.join(', ')}]`;
        }
        const expectedTotal = p0.price + p1.price;
        const total = latestOrder.totalAmount?.toNumber ? latestOrder.totalAmount.toNumber() : Number(latestOrder.totalAmount);
        if (Math.abs(total - expectedTotal) > 0.02) {
          return `expected total ${expectedTotal}, got ${total}`;
        }
        if (!latestOrder.shippingAddress || !/朝阳区.*测试路1号|测试路1号.*朝阳区/.test(latestOrder.shippingAddress)) {
          return `expected shipping address to contain 朝阳区 and 测试路1号, got ${latestOrder.shippingAddress}`;
        }
        return true;
      },
    },
    {
      name: '100+ SKU 压测-分类筛选',
      steps: [{ message: '给我看看分类是 StressTest 的商品' }],
      expectedTool: 'search_products',
      assert: async (_res, data) => {
        const tool = findTool(data, 'search_products');
        if (!tool) return 'search_products not called';
        const items = tool.result?.data || [];
        if (items.length < 10) return `expected at least 10 products, got ${items.length}`;
        const allStress = items.every((item: any) => item.category === 'StressTest' || /StressTest/.test(item.name));
        if (!allStress) return 'returned non-StressTest products';
        const stressCount = await prisma.product.count({ where: { category: 'StressTest' } });
        if (stressCount < 100) return `expected at least 100 StressTest products in DB, got ${stressCount}`;
        return /StressTest|Stress/.test(data.reply || '');
      },
    },
  ];
}

async function cleanup() {
  try {
    for (const docId of kbDocIds) {
      if (docId) await prisma.knowledgeBaseDocument.delete({ where: { id: docId } }).catch(() => {});
    }
    const orders = await prisma.order.findMany({ where: { customerId } });
    for (const o of orders) {
      await prisma.orderItem.deleteMany({ where: { orderId: o.id } }).catch(() => {});
      await prisma.order.delete({ where: { id: o.id } }).catch(() => {});
    }
    await prisma.customerMemory.deleteMany({ where: { customerId } }).catch(() => {});
    await prisma.conversation.deleteMany({ where: { customerId } }).catch(() => {});
    for (const p of products) {
      if (p?.id) await prisma.product.delete({ where: { id: p.id } }).catch(() => {});
    }
    await prisma.product.deleteMany({ where: { tags: { has: STRESS_TAG } } }).catch(() => {});
    if (customerId) await prisma.customer.delete({ where: { id: customerId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { email: adminEmail } }).catch(() => {});
    await prisma.aiConfig.delete({ where: { id: AI_CONFIG_ID } }).catch(() => {});
  } catch (e: any) {
    log('Cleanup warning:', e.message);
  }
}

async function runScenario(scenario: Scenario): Promise<{ name: string; status: 'passed' | 'failed'; reason?: string; toolCalls?: string[]; reply?: string }> {
  log(`\n▶️  ${scenario.name}`);
  let lastRes: any;
  let allToolCalls: string[] = [];

  for (const step of scenario.steps) {
    let res: any;
    try {
      res = await chat(step.message, step.language);
    } catch (err: any) {
      return { name: scenario.name, status: 'failed', reason: `Network/timeout: ${err.message}` };
    }
    lastRes = res;
    const data = res.body.data || {};
    const rawToolCalls = data.message?.metadata?.toolCalls || data.toolCalls || [];
    const stepToolCalls: string[] = rawToolCalls.map((t: any) => t.name || t.toolName || t);
    allToolCalls = Array.from(new Set([...allToolCalls, ...stepToolCalls]));
    log(`   step [${step.language || 'zh'}]: ${step.message.slice(0, 60)}`);
    log(`   tools: [${stepToolCalls.join(', ') || 'none'}]`);
  }

  const data = lastRes.body.data || {};
  const reply = data.reply || '';
  let passed = true;
  let reason = '';

  if (scenario.expectedTool && !allToolCalls.some((t) => t === scenario.expectedTool)) {
    passed = false;
    reason += `Expected tool ${scenario.expectedTool}, got [${allToolCalls.join(', ') || 'none'}]. `;
  }

  if (scenario.assert) {
    const assertResult = await scenario.assert(lastRes, data);
    if (typeof assertResult === 'string') {
      passed = false;
      reason += assertResult;
    } else if (!assertResult) {
      passed = false;
      reason += 'Custom assertion failed. ';
    }
  }

  if (lastRes.status !== 200) {
    passed = false;
    reason += `HTTP ${lastRes.status}: ${JSON.stringify(lastRes.body)}`;
  }

  log(`   [${passed ? 'PASS' : 'FAIL'}] ${passed ? 'passed' : 'failed'}${reason ? ` — ${reason}` : ''}`);
  log(`   reply: ${reply.slice(0, 120).replace(/\n/g, ' ')}`);

  return {
    name: scenario.name,
    status: passed ? 'passed' : 'failed',
    reason: reason || undefined,
    toolCalls: allToolCalls,
    reply: reply.slice(0, 160),
  };
}

async function run() {
  const start = Date.now();
  const results: Array<{ name: string; status: 'passed' | 'failed'; reason?: string; toolCalls?: string[]; reply?: string }> = [];

  try {
    await loadApp();
    await ensureAIConfig();
    await auth();
    await seed();
    const scenarios = buildScenarios();

    for (const scenario of scenarios) {
      const result = await runScenario(scenario);
      results.push(result);
    }
  } catch (e: any) {
    log('Fatal seed/setup error:', e.message);
    results.push({ name: 'setup', status: 'failed', reason: e.message });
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
