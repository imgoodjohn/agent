import 'dotenv/config';
import { ChatService } from '../src/services/ai/chatService';
import prisma from '../src/config/database';

async function main() {
  await prisma.$connect();

  const customer = await prisma.customer.create({
    data: { phoneNumber: `+8613900000${Math.floor(Math.random()*1000).toString().padStart(4,'0')}`, name: '真实测试客户', email: 'x@example.com', tags: ['vip'] },
  });

  const service = new ChatService();
  (service as any).aiService.chat = async (messages: any[]) => {
    console.log('--- SYSTEM PROMPT ---');
    console.log(JSON.stringify(messages.find((m) => m.role === 'system'), null, 2));
    console.log('--- USER MESSAGE ---');
    console.log(JSON.stringify(messages.find((m) => m.role === 'user'), null, 2));
    return { content: JSON.stringify({ message: 'ok', message_zh: 'ok', intent: 'inquiry', confidence: 0.9, suggested_tags: [], requires_human: false }) };
  };

  await service.processText(customer.id, 'Hi, I want to buy an iPhone 15 Pro Max. How much is it?', [], 'en');

  await prisma.customer.delete({ where: { id: customer.id } });
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
