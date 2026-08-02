import 'dotenv/config';
import bcrypt from 'bcrypt';
import prisma from '../src/config/database';

export const E2E_ADMIN_EMAIL = 'e2e-admin@example.com';
export const E2E_ADMIN_PASSWORD = 'E2eAdmin123!';
export const E2E_CALLBACK_SECRET = 'e2e-external-order-secret';

export default async function globalSetup() {
  // Reset dev DB state (keep schema, remove seeded rows)
  await prisma.$transaction([
    prisma.workflowExecution.deleteMany(),
    prisma.scheduledMessage.deleteMany(),
    prisma.followUpLog.deleteMany(),
    prisma.orderItem.deleteMany(),
    prisma.order.deleteMany(),
    prisma.product.deleteMany(),
    prisma.conversation.deleteMany(),
    prisma.customer.deleteMany(),
    prisma.auditLog.deleteMany(),
    prisma.user.deleteMany({ where: { email: { contains: 'e2e-' } } }),
  ]).catch(() => {});

  // Seed admin user (first user is auto admin, force here to be safe)
  const passwordHash = await bcrypt.hash(E2E_ADMIN_PASSWORD, 10);
  const user = await prisma.user.upsert({
    where: { email: E2E_ADMIN_EMAIL },
    update: {},
    create: { email: E2E_ADMIN_EMAIL, passwordHash, role: 'admin', name: 'E2E Admin' },
  });

  // Seed AI config with Zeabur/OpenAI credentials from env
  const openaiApiKey = process.env.OPENAI_API_KEY;
  const openaiBaseUrl = process.env.OPENAI_BASE_URL;
  const openaiModel = process.env.OPENAI_MODEL || 'gpt-4';
  if (openaiApiKey) {
    await prisma.aiConfig.upsert({
      where: { id: 'e2e-chat-config' },
      update: {
        apiKey: openaiApiKey,
        apiUrl: openaiBaseUrl,
        modelName: openaiModel,
        openaiApiKey,
        openaiModel,
        customEndpoint: openaiBaseUrl,
        provider: openaiBaseUrl?.includes('openai.com') ? 'openai' : 'custom',
      },
      create: {
        id: 'e2e-chat-config',
        purpose: 'chat',
        provider: openaiBaseUrl?.includes('openai.com') ? 'openai' : 'custom',
        apiKey: openaiApiKey,
        apiUrl: openaiBaseUrl,
        modelName: openaiModel,
        openaiApiKey,
        openaiModel,
        customEndpoint: openaiBaseUrl,
        isActive: true,
        confidenceThreshold: 0.7,
        waitForCustomerMaxSeconds: 10,
      },
    });
  }

  // Seed integration config for external order callback
  await prisma.integrationConfig.upsert({
    where: { id: 'e2e-integration-config' },
    update: { externalOrderCallbackSecret: E2E_CALLBACK_SECRET },
    create: { id: 'e2e-integration-config', externalOrderCallbackSecret: E2E_CALLBACK_SECRET },
  });

  // Seed sample customer, product, conversation for inbox tests
  const customer = await prisma.customer.upsert({
    where: { phoneNumber: '+8613900000001' },
    update: {},
    create: {
      phoneNumber: '+8613900000001',
      name: 'E2E Customer',
      tags: ['e2e'],
    },
  });

  await prisma.product.upsert({
    where: { sku: 'E2E-SKU-001' },
    update: {},
    create: { sku: 'E2E-SKU-001', name: 'E2E Product', price: 99.99, stock: 100, tags: ['e2e'] },
  });

  const existingConv = await prisma.conversation.findFirst({
    where: { customerId: customer.id },
  });
  if (!existingConv) {
    await prisma.conversation.create({
      data: {
        customerId: customer.id,
        messages: [
          { from: 'customer', content: 'Hello, I want to buy E2E Product', timestamp: new Date().toISOString() },
        ],
        status: 'unread',
      },
    });
  }

  // Expose seeded admin id for tests (Playwright env is isolated, so write to a file)
  process.env.E2E_ADMIN_ID = user.id;
  console.log('[global-setup] Seeded E2E admin and sample data');
}
