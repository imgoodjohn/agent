/**
 * External Order System Callback Demo
 *
 * This script simulates an external ERP/OMS pushing an order status update
 * to the WhatsApp AI CS system via the unauthenticated callback endpoint
 * POST /api/orders/callback (secured by externalOrderCallbackSecret).
 *
 * Run after starting the dev server:
 *   npm run dev
 *   npx tsx scripts/external-order-demo.ts
 */

import 'dotenv/config';
import axios from 'axios';
import prisma from '../src/config/database';

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const CALLBACK_SECRET = process.env.EXTERNAL_ORDER_CALLBACK_SECRET || 'demo-external-order-secret';

async function http(method: 'post' | 'get' | 'patch', path: string, data?: any, headers?: any) {
  const res = await axios({ method, url: `${BASE_URL}${path}`, data, headers });
  return res.data;
}

async function ensureIntegrationConfig() {
  const existing = await prisma.integrationConfig.findFirst();
  if (existing?.externalOrderCallbackSecret) return existing.externalOrderCallbackSecret;

  const created = await prisma.integrationConfig.create({
    data: { externalOrderCallbackSecret: CALLBACK_SECRET },
  });
  return created.externalOrderCallbackSecret!;
}

async function main() {
  console.log('=== External Order System Callback Demo ===\n');

  const callbackSecret = await ensureIntegrationConfig();
  console.log(`Callback secret configured: ${callbackSecret.slice(0, 4)}...${callbackSecret.slice(-4)}`);

  // 1. Ensure admin user exists
  const email = `demo-admin@example.com`;
  const password = 'DemoPass123!';
  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    const bcrypt = await import('bcrypt');
    user = await prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(password, 10),
        role: 'admin',
      },
    });
    console.log(`Created admin user: ${user.email}`);
  } else {
    console.log(`Using existing admin user: ${user.email}`);
  }

  const loginRes: any = await http('post', '/api/auth/login', { email, password });
  const token = loginRes.data.token;
  console.log(`Logged in, token: ${token.slice(0, 12)}...`);

  // 2. Seed customer and product
  const phone = `+86138${Date.now().toString().slice(-8)}`;
  const customer = await prisma.customer.upsert({
    where: { phoneNumber: phone },
    update: {},
    create: { phoneNumber: phone, name: 'Demo Customer', tags: ['external_order_demo'] },
  });
  console.log(`Customer: ${customer.name} (${customer.phoneNumber})`);

  const sku = `DEMO-SKU-${Date.now()}`;
  const product = await prisma.product.upsert({
    where: { sku },
    update: {},
    create: { sku, name: 'Demo Product', price: 199.99, stock: 100 },
  });
  console.log(`Product: ${product.name} (${product.sku}) stock=${product.stock}`);

  // 3. Create an order through the API
  const orderRes: any = await http(
    'post',
    '/api/orders',
    {
      customerId: customer.id,
      productId: product.id,
      orderType: 'delivery',
      quantity: 2,
      shippingAddress: '123 Innovation Rd, Shenzhen',
      consultedSku: product.sku,
      summary: 'Demo order created by external-order-demo.ts',
    },
    { Authorization: `Bearer ${token}` }
  );
  const order = orderRes.data.order;
  console.log(`Created order: ${order.orderNumber} status=${order.status}`);

  // 4. Simulate external OMS callback: order shipped
  const callbackPayload = {
    ext_order_id: order.orderNumber,
    cs_customer_id: customer.id,
    phone_number: customer.phoneNumber,
    status: 'shipped',
    secret: callbackSecret,
    timestamp: new Date().toISOString(),
    carrier: 'SF Express',
    trackingNumber: `SF${Date.now()}`,
  };

  console.log('\nSending external callback:', JSON.stringify(callbackPayload, null, 2));
  const callbackRes: any = await http('post', '/api/orders/callback', callbackPayload);
  console.log('Callback response:', JSON.stringify(callbackRes, null, 2));

  // 5. Verify the order status was updated in the database
  const updated = await prisma.order.findUnique({
    where: { id: order.id },
    include: { customer: { select: { phoneNumber: true, name: true } } },
  });
  console.log('\nUpdated order in DB:', JSON.stringify(updated, null, 2));

  console.log('\n=== Demo completed successfully ===');
}

main()
  .catch((err) => {
    console.error('Demo failed:', err?.response?.data || err.message || err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
