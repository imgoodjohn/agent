import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';
import prisma from '../src/config/database';
import { ChatService } from '../src/services/ai/chatService';
import { MediaPart } from '../src/services/ai/mediaTranslationAgent';

/**
 * 模拟 WhatsApp 用户发送 text / image / voice 消息到平台。
 * 需要环境变量：
 *   ZEBUR_API_KEY=sk-xxx
 *   ZEBUR_BASE_URL=https://hnd1.aihub.zeabur.ai/
 *   ZEBUR_CHAT_MODEL=gpt-4o
 *   ZEBUR_IMAGE_MODEL=gpt-4o
 *
 * 会写入本地 DB，可以在后台「收件箱」查看会话、语音、图片。
 */
const API_KEY = process.env.ZEBUR_API_KEY;
const BASE_URL = process.env.ZEBUR_BASE_URL || 'https://hnd1.aihub.zeabur.ai/';
const CHAT_MODEL = process.env.ZEBUR_CHAT_MODEL || 'gpt-4o';
const IMAGE_MODEL = process.env.ZEBUR_IMAGE_MODEL || 'gpt-4o';

async function seedAiConfig() {
  if (!API_KEY) {
    throw new Error('请设置环境变量 ZEBUR_API_KEY');
  }
  await prisma.aiConfig.deleteMany({ where: { purpose: { in: ['chat', 'image', 'voice'] } } });
  await prisma.aiConfig.createMany({
    data: [
      {
        purpose: 'chat',
        provider: 'custom',
        apiUrl: BASE_URL,
        apiKey: API_KEY,
        modelName: CHAT_MODEL,
        isActive: true,
        confidenceThreshold: 0.7,
        maxTokens: 1000,
        temperature: 0.7,
      },
      {
        purpose: 'image',
        provider: 'custom',
        apiUrl: BASE_URL,
        apiKey: API_KEY,
        modelName: IMAGE_MODEL,
        imageModel: IMAGE_MODEL,
        isActive: true,
        confidenceThreshold: 0.7,
        maxTokens: 500,
        temperature: 0.3,
      },
      {
        purpose: 'voice',
        provider: 'custom',
        apiUrl: BASE_URL,
        apiKey: API_KEY,
        modelName: CHAT_MODEL,
        audioModel: 'whisper-1',
        isActive: true,
        confidenceThreshold: 0.7,
        maxTokens: 1000,
        temperature: 0.3,
      },
    ],
  });
  console.log('AI config seeded for chat/image/voice');
}

async function seedProduct() {
  const product = await prisma.product.upsert({
    where: { sku: 'IPHONE15PRO' },
    update: {
      imageUrl: '/uploads/images/sim_iphone15.png',
    },
    create: {
      sku: 'IPHONE15PRO',
      name: 'iPhone 15 Pro',
      description: 'Apple iPhone 15 Pro 128GB',
      price: new Prisma.Decimal('999.00'),
      stock: 10,
      category: 'Smartphone',
      imageUrl: '/uploads/images/sim_iphone15.png',
    },
  });
  console.log('Product seeded:', product.id, product.sku);
  return product;
}

async function main() {
  await seedAiConfig();
  await seedProduct();

  const phone = process.env.SIM_PHONE || '+5511999999999';
  const { tagService } = await import('../src/services/tag.service');
  const tagIds = await tagService.ensureTags(['simulated', 'whatsapp']);
  const customer = await prisma.customer.upsert({
    where: { phoneNumber: phone },
    update: {},
    create: {
      phoneNumber: phone,
      tags: tagIds,
    },
  });

  const imageBuffer = fs.readFileSync(path.join(process.cwd(), 'uploads/images/sim_iphone15.png'));
  const audioBuffer = fs.readFileSync(path.join(process.cwd(), 'uploads/audio/sim_voice.mp3'));

  const parts: MediaPart[] = [
    { type: 'text', content: 'Olá, quanto custa o iPhone 15 Pro?' },
    {
      type: 'image',
      buffer: imageBuffer,
      mimeType: 'image/png',
      imageUrl: '/uploads/images/sim_iphone15.png',
    },
    {
      type: 'voice',
      buffer: audioBuffer,
      mimeType: 'audio/mpeg',
      content: 'Quero comprar, pode fazer o pedido?',
      audioUrl: '/uploads/audio/sim_voice.mp3',
    },
  ];

  const chatService = new ChatService();
  let conversation = await prisma.conversation.findFirst({
    where: { customerId: customer.id },
    orderBy: { lastMessageAt: 'desc' },
  });
  if (!conversation) {
    conversation = await prisma.conversation.create({
      data: { customerId: customer.id, messages: [], status: 'unread' },
    });
  }
  const result = await chatService.processMessage(customer.id, parts, [], 'auto');

  const customerMessages: any[] = (result.parts || []).map((part: any, i: number) => ({
    id: `msg_${Date.now()}_${i}`,
    from: 'customer',
    type: part.type,
    content: part.content,
    contentZh: part.contentZh,
    audioUrl: part.audioUrl,
    imageUrl: part.imageUrl,
    timestamp: new Date(Date.now() + i).toISOString(),
    metadata: { confidence: part.confidence },
  }));
  if (customerMessages.length === 0) {
    customerMessages.push({
      id: `msg_${Date.now()}`,
      from: 'customer',
      type: 'mixed',
      content: result.originalText || '[消息]',
      contentZh: result.originalTextZh,
      audioUrl: result.audioUrl,
      imageUrl: result.imageUrl,
      timestamp: new Date().toISOString(),
      metadata: { confidence: result.confidence, messageType: 'mixed' },
    });
  }

  const aiMessages: any[] = [];
  if (!result.waitForCustomer) {
    if (result.messages && result.messages.length > 0) {
      result.messages.forEach((m: any, i: number) => {
        aiMessages.push({
          id: `msg_${Date.now()}_reply_${i}`,
          from: 'ai',
          content: m.content,
          contentZh: m.contentZh,
          timestamp: new Date(Date.now() + i).toISOString(),
          metadata: {
            intent: result.intent,
            confidence: result.confidence,
            toolCallCount: result.toolCallCount,
          },
        });
      });
    } else {
      aiMessages.push({
        id: `msg_${Date.now()}_reply`,
        from: 'ai',
        content: result.content,
        contentZh: result.contentZh,
        timestamp: new Date().toISOString(),
        metadata: {
          intent: result.intent,
          confidence: result.confidence,
          toolCallCount: result.toolCallCount,
        },
      });
    }
  }

  let messages: any[] = [...((conversation.messages as any[]) || []), ...customerMessages, ...aiMessages];

  if (conversation) {
    conversation = await prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        messages,
        status: result.requiresHuman ? 'processing' : 'unread',
        lastMessageAt: new Date(),
        lastCustomerMessageAt: new Date(),
      },
    });
  } else {
    conversation = await prisma.conversation.create({
      data: {
        customerId: customer.id,
        messages,
        status: result.requiresHuman ? 'processing' : 'unread',
        lastMessageAt: new Date(),
        lastCustomerMessageAt: new Date(),
      },
    });
  }

  console.log('\n=== WhatsApp Simulation Result ===');
  console.log('Conversation ID:', conversation.id);
  console.log('Customer ID:', customer.id);
  console.log('Original text:', result.originalText);
  console.log('Original text zh:', result.originalTextZh);
  console.log('AI reply:', result.content);
  console.log('AI reply zh:', result.contentZh);
  console.log('Intent:', result.intent);
  console.log('Replies:', result.replies);
  console.log('RepliesZh:', result.repliesZh);
  console.log('Tool calls:', result.toolCallCount);
  console.log('Requires human:', result.requiresHuman, result.requiresHumanReason);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
