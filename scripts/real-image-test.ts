import { readFileSync, existsSync } from 'fs';
import prisma from '../src/config/database';
import { ChatService } from '../src/services/ai/chatService';

const MODEL = process.env.OPENAI_MODEL || 'gpt-4o';
const API_URL = process.env.OPENAI_BASE_URL || 'https://hnd1.aihub.zeabur.ai/';
const API_KEY = process.env.OPENAI_API_KEY || '';

async function main() {
  if (!API_KEY) {
    console.error('OPENAI_API_KEY not set');
    process.exit(1);
  }

  await prisma.$connect();

  await prisma.aiConfig.deleteMany({});
  await prisma.conversation.deleteMany({});
  await prisma.customer.deleteMany({ where: { phoneNumber: { contains: '+86139' } } });
  await prisma.product.deleteMany({ where: { sku: { contains: 'TEST' } } });

  await prisma.aiConfig.createMany({
    data: [
      { purpose: 'chat', provider: 'custom', apiUrl: API_URL, apiKey: API_KEY, modelName: MODEL, maxTokens: 1000, temperature: 0.7, confidenceThreshold: 0.7 },
      { purpose: 'translation', provider: 'custom', apiUrl: API_URL, apiKey: API_KEY, modelName: MODEL, maxTokens: 500, temperature: 0.3 },
      { purpose: 'voice', provider: 'custom', apiUrl: API_URL, apiKey: API_KEY, modelName: MODEL, audioModel: 'whisper-1' },
    ],
  });

  const product = await prisma.product.create({
    data: {
      sku: 'TEST-IPHONE-15',
      name: 'iPhone 15 Pro Max 256GB',
      description: 'Latest Apple iPhone with titanium design and A17 Pro chip.',
      price: 999,
      stock: 10,
      category: 'smartphone',
      tags: ['apple', 'iphone', 'premium'],
      imageUrl: 'https://example.com/iphone.jpg',
    },
  });

  const customer = await prisma.customer.create({
    data: {
      phoneNumber: '+8613900000012',
      name: 'Image Test Customer',
      tags: [],
    },
  });

  const imagePath = process.argv[2] || 'uploads/test-iphone.jpg';
  if (!existsSync(imagePath)) {
    console.error(`Image not found: ${imagePath}. Provide a path to a real product image.`);
    process.exit(1);
  }
  const buffer = readFileSync(imagePath);
  const chat = new ChatService();

  const start = Date.now();
  const result = await chat.processImageFromBuffer(customer.id, buffer, 'image/jpeg', undefined, [], 'en');
  const duration = Date.now() - start;

  console.log(`Duration: ${duration}ms`);
  console.log(`Language: ${result.language}`);
  console.log(`Original (image description): ${result.originalText}`);
  console.log(`OriginalZh: ${result.originalTextZh}`);
  console.log(`Reply: ${result.content}`);
  console.log(`ReplyZh: ${result.contentZh}`);
  console.log(`Confidence: ${result.confidence ?? 'N/A'}`);
  console.log(`Intent: ${result.intent}`);
  console.log(`SuggestedTags: ${JSON.stringify(result.suggestedTags)}`);
  console.log(`RequiresHuman: ${result.requiresHuman}`);

  const updatedCustomer = await prisma.customer.findUnique({ where: { id: customer.id } });
  console.log(`Customer tags after image: ${JSON.stringify(updatedCustomer?.tags)}`);

  // Cleanup
  await prisma.conversation.deleteMany({ where: { customerId: customer.id } });
  await prisma.customer.delete({ where: { id: customer.id } });
  await prisma.product.delete({ where: { id: product.id } });
  await prisma.aiConfig.deleteMany({});
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
