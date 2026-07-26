import { Router } from 'express';
import { Request, Response } from 'express';
import prisma from '../config/database';
import { logger } from '../utils/logger';
import crypto from 'crypto';
import multer from 'multer';
import { whatsAppQueue } from '../services/queue/messageQueue';
import { authenticate } from '../middleware/auth';
import { ChatService } from '../services/ai/chatService';
import { WhatsAppMediaService } from '../services/whatsapp/mediaService';
import { getWebSocketService } from '../services/websocket.service';
import { WorkflowService } from '../services/workflow.service';
import { MediaPart } from '../services/ai/mediaTranslationAgent';

const router = Router();
const workflowService = new WorkflowService();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function buildHistory(messages: any[]): any[] {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter((m) => m.content || m.contentZh || m.customerContent)
    .slice(-20)
    .map((m) => ({
      role: m.from === 'customer' ? 'user' : 'assistant',
      content: m.customerContent || m.content || m.contentZh || '',
    }));
}

function extractOrderContext(toolCalls: any[] = []): { orderId?: string; orderStatus?: string } {
  const orderContext: { orderId?: string; orderStatus?: string } = {};
  for (const call of toolCalls) {
    if (call?.name === 'create_order' && call?.result?.success && call?.result?.data?.id) {
      orderContext.orderId = call.result.data.id;
      orderContext.orderStatus = call.result.data.status || orderContext.orderStatus;
    }
    if (call?.name === 'update_order_status' && call?.result?.success && call?.result?.data?.id) {
      orderContext.orderId = call.result.data.id;
      orderContext.orderStatus = call.result.data.status || orderContext.orderStatus;
    }
    if (call?.name === 'check_order_status' && call?.result?.success && call?.result?.data?.[0]?.id) {
      const order = call.result.data[0];
      orderContext.orderId = order.id;
      orderContext.orderStatus = order.status || orderContext.orderStatus;
    }
  }
  return orderContext;
}

// Webhook验证（GET请求）
router.get('/webhook', async (req: Request, res: Response) => {
  try {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    // 获取配置的验证token
    const config = await prisma.integrationConfig.findFirst({
      where: { isActive: true },
    });

    if (mode === 'subscribe' && token === config?.whatsappVerifyToken) {
      logger.info('Webhook verified successfully');
      return res.status(200).send(challenge);
    } else {
      logger.warn('Webhook verification failed', { mode, token });
      return res.sendStatus(403);
    }
  } catch (error) {
    logger.error('Webhook verification error', { error });
    return res.sendStatus(500);
  }
});

// Webhook消息接收（POST请求）
router.post('/webhook', async (req: Request, res: Response) => {
  try {
    const body = req.body;

    // 验证签名（可选但推荐）
    const signature = req.headers['x-hub-signature-256'] as string;
    if (signature) {
      const config = await prisma.integrationConfig.findFirst({
        where: { isActive: true },
      });

      if (config?.metaAppSecret) {
        const rawBody = (req as any).rawBody || Buffer.from(JSON.stringify(body));
        const expectedSignature = crypto
          .createHmac('sha256', config.metaAppSecret)
          .update(rawBody)
          .digest('hex');

        if (`sha256=${expectedSignature}` !== signature) {
          logger.warn('Invalid webhook signature');
          return res.sendStatus(403);
        }
      }
    }

    // 快速响应200（WhatsApp要求5秒内响应）
    res.sendStatus(200);

    // 异步入队处理，避免阻塞webhook响应
    if (body.object === 'whatsapp_business_account') {
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          if (change.field === 'messages') {
            const messages = change.value.messages || [];
            for (const message of messages) {
              const phone = message.from;
              const profile = change.value.contacts?.find((c: any) => c.wa_id === phone)?.profile;
              whatsAppQueue.enqueueIncoming(phone, { ...message, profile });
            }
          }
        }
      }
    }

    return;
  } catch (error) {
    logger.error('Webhook processing error', { error });
    return res.sendStatus(500);
  }
});

// 模拟 WhatsApp 用户 incoming 消息（支持 text / audio / image）
router.post(
  '/simulate',
  authenticate,
  upload.fields([
    { name: 'audio', maxCount: 1 },
    { name: 'image', maxCount: 1 },
  ]),
  async (req: Request, res: Response) => {
    try {
      const { phone, text, caption, language, transcription } = req.body;
      if (!phone) {
        return res.status(400).json({ status: 'error', message: 'phone is required' });
      }

      const files = (req.files || {}) as { [fieldname: string]: Express.Multer.File[] };
      const audioFile = files.audio?.[0];
      const imageFile = files.image?.[0];
      if (!text && !audioFile && !imageFile) {
        return res.status(400).json({ status: 'error', message: 'text, audio or image is required' });
      }

      // 查找或创建客户与会话
      let customer = await prisma.customer.findUnique({ where: { phoneNumber: phone } });
      if (!customer) {
        customer = await prisma.customer.create({
          data: {
            phoneNumber: phone,
            tags: [],
          },
        });
        const newCustomerId = customer.id;
        workflowService.trigger('customer_created', { customerId: newCustomerId }).catch((error: any) => {
          logger.error('Workflow customer_created trigger failed', { error: error.message, customerId: newCustomerId });
        });
      }

      let conversation = await prisma.conversation.findFirst({
        where: { customerId: customer.id },
        orderBy: { lastMessageAt: 'desc' },
      });
      if (!conversation) {
        conversation = await prisma.conversation.create({
          data: {
            customerId: customer.id,
            messages: [],
            status: 'unread',
          },
        });
      }

      const mediaService = new WhatsAppMediaService();
      const parts: MediaPart[] = [];

      if (audioFile) {
        const fileName = `${Date.now()}_${audioFile.originalname || 'audio'}`;
        const audioUrl = await mediaService.saveAudioFile(audioFile.buffer, fileName);
        parts.push({
          type: 'voice',
          buffer: audioFile.buffer,
          mimeType: audioFile.mimetype,
          // 测试场景可提供转录文本绕过 ASR；真实 WhatsApp  webhook 不会传 transcription
          content: transcription,
          audioUrl,
        });
      }

      if (imageFile) {
        const fileName = `${Date.now()}_${imageFile.originalname || 'image'}`;
        const imageUrl = await mediaService.saveImageFile(imageFile.buffer, fileName);
        parts.push({
          type: 'image',
          buffer: imageFile.buffer,
          mimeType: imageFile.mimetype,
          caption,
          imageUrl,
        });
      }

      if (text) {
        parts.push({ type: 'text', content: text });
      }

      const history = buildHistory((conversation?.messages as any[]) || []);
      const chatService = new ChatService();
      const result = await chatService.processMessage(customer.id, parts, history, language);

      // 重新读取会话，以获取 wait_for_customer 等工具对 context 的更新
      conversation = await prisma.conversation.findUnique({
        where: { id: conversation!.id },
      });

      // Each input part becomes its own customer message; the AI reply may be split into multiple messages
      const customerMessages: any[] = (result.parts || []).map((part: any, i: number) => ({
        id: `msg_${Date.now()}_${i}`,
        from: 'customer',
        type: part.type,
        content: part.content,
        contentZh: part.contentZh,
        audioUrl: part.audioUrl,
        imageUrl: part.imageUrl,
        timestamp: new Date(Date.now() + i).toISOString(),
        read: false,
        metadata: { confidence: part.confidence },
      }));
      if (customerMessages.length === 0) {
        const customerType = audioFile ? 'voice' : imageFile ? 'image' : 'text';
        customerMessages.push({
          id: `msg_${Date.now()}`,
          from: 'customer',
          type: customerType,
          content: result.originalText || '[消息]',
          contentZh: result.originalTextZh,
          audioUrl: result.audioUrl,
          imageUrl: result.imageUrl,
          timestamp: new Date().toISOString(),
          read: false,
          metadata: { confidence: result.confidence, messageType: customerType },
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

      let allMessages = [...((conversation?.messages as any[]) || []), ...customerMessages, ...aiMessages];
      const lastCustomerMessageAt = customerMessages.length > 0
        ? new Date(customerMessages[customerMessages.length - 1].timestamp)
        : new Date();
      const prevContext = (conversation?.context as any) || {};
      const orderContext = extractOrderContext(result.toolCalls);
      const context = {
        ...prevContext,
        ...orderContext,
        aiHandling: !result.requiresHuman,
        requiresHuman: !!result.requiresHuman,
        reason: result.requiresHumanReason || '',
        language: result.language || prevContext.language || 'auto',
        waitForCustomerUntil: result.waitForCustomer ? prevContext.waitForCustomerUntil : undefined,
      };
      const includeCustomer = {
        customer: {
          select: { phoneNumber: true, name: true },
        },
      };

      if (conversation) {
        conversation = await prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            messages: allMessages,
            status: 'unread',
            lastMessageAt: new Date(),
            lastCustomerMessageAt,
            context,
          },
          include: includeCustomer,
        });
      } else {
        conversation = await prisma.conversation.create({
          data: {
            customerId: customer.id,
            messages: allMessages,
            status: 'unread',
            lastMessageAt: new Date(),
            lastCustomerMessageAt,
            context,
          },
          include: includeCustomer,
        });
      }

      const wsService = getWebSocketService();
      if (wsService) {
        for (const m of customerMessages) {
          wsService.broadcastNewMessage(conversation.id, m);
        }
        for (const m of aiMessages) {
          wsService.broadcastNewMessage(conversation.id, m);
        }
        wsService.broadcastConversationUpdate(conversation.id, {
          status: 'unread',
          ...context,
        });
        if (result.requiresHuman) {
          wsService.broadcastToAllAgents('conversation:needsHuman', {
            conversation,
            customerId: customer.id,
            reason: result.requiresHumanReason || 'unknown',
            confidence: result.confidence,
            customerPhone: customer.phoneNumber,
            customerName: customer.name,
            lastMessage: result.content?.substring(0, 100) || '',
          });
        }
      }

      workflowService.trigger('message_received', { customerId: customer.id, conversationId: conversation.id, orderId: context.orderId, status: context.orderStatus }).catch((error: any) => {
        logger.error('Workflow message_received trigger failed', { error: error.message, customerId: customer.id, conversationId: conversation.id });
      });

      logger.info('WhatsApp simulation processed', {
        phone,
        conversationId: conversation.id,
        requiresHuman: result.requiresHuman,
      });

      return res.json({
        status: 'success',
        data: {
          conversationId: conversation.id,
          customerId: customer.id,
          result,
        },
      });
    } catch (error: any) {
      logger.error('WhatsApp simulation error', { error: error.message });
      return res.status(500).json({ status: 'error', message: error.message });
    }
  }
);

export default router;
