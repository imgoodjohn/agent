import { Router } from 'express';
import { Request, Response } from 'express';
import prisma from '../config/database';
import { logger } from '../utils/logger';
import crypto from 'crypto';

const router = Router();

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
      res.status(200).send(challenge);
    } else {
      logger.warn('Webhook verification failed', { mode, token });
      res.sendStatus(403);
    }
  } catch (error) {
    logger.error('Webhook verification error', { error });
    res.sendStatus(500);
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

      if (config?.whatsappVerifyToken) {
        const expectedSignature = crypto
          .createHmac('sha256', config.whatsappVerifyToken)
          .update(JSON.stringify(body))
          .digest('hex');

        if (`sha256=${expectedSignature}` !== signature) {
          logger.warn('Invalid webhook signature');
          return res.sendStatus(403);
        }
      }
    }

    // 快速响应200（WhatsApp要求5秒内响应）
    res.sendStatus(200);

    // 异步处理消息
    if (body.object === 'whatsapp_business_account') {
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          if (change.field === 'messages') {
            const messages = change.value.messages || [];
            for (const message of messages) {
              await handleIncomingMessage(message, change.value);
            }
          }
        }
      }
    }
  } catch (error) {
    logger.error('Webhook processing error', { error });
  }
});

// 处理入站消息
async function handleIncomingMessage(message: any, value: any) {
  try {
    const phoneNumber = message.from;
    const messageType = message.type;
    const messageId = message.id;
    const timestamp = message.timestamp;

    logger.info('Processing WhatsApp message', {
      from: phoneNumber,
      type: messageType,
      id: messageId,
    });

    // 1. 查找或创建客户
    let customer = await prisma.customer.findUnique({
      where: { phoneNumber },
    });

    let isNewCustomer = false;

    if (!customer) {
      // 自动创建新客户
      const profile = value.contacts?.find((c: any) => c.wa_id === phoneNumber)?.profile;
      customer = await prisma.customer.create({
        data: {
          phoneNumber,
          name: profile?.name || undefined,
          tags: ['whatsapp', 'new_customer'], // 仅新客户打默认标签
        },
      });

      isNewCustomer = true;

      logger.info('New customer created from WhatsApp', {
        customerId: customer.id,
        phoneNumber,
        name: customer.name,
      });
    }

    // 2. 提取消息内容
    let messageContent = '';
    let messageMetadata: any = {};

    switch (messageType) {
      case 'text':
        messageContent = message.text.body;
        break;

      case 'audio':
      case 'voice':
        messageContent = '[语音消息]';
        messageMetadata = {
          audioId: message.audio?.id || message.voice?.id,
          mimeType: message.audio?.mime_type || message.voice?.mime_type,
        };
        break;

      case 'image':
        messageContent = message.image.caption || '[图片]';
        messageMetadata = {
          mediaId: message.image.id,
          mimeType: message.image.mime_type,
        };
        break;

      case 'document':
        messageContent = message.document.filename || '[文档]';
        messageMetadata = {
          mediaId: message.document.id,
          mimeType: message.document.mime_type,
        };
        break;

      default:
        messageContent = `[${messageType}消息]`;
    }

    // 3. 查找或创建会话（24小时内的会话视为同一个会话）
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    let conversation = await prisma.conversation.findFirst({
      where: {
        customerId: customer.id,
        status: { in: ['unread', 'read', 'processing'] }, // 未关闭的会话
        lastMessageAt: { gte: oneDayAgo }, // 24小时内
      },
      orderBy: { lastMessageAt: 'desc' },
    });

    const newMessage = {
      id: messageId,
      from: 'customer',
      content: messageContent,
      type: messageType,
      timestamp: new Date(parseInt(timestamp) * 1000).toISOString(),
      metadata: messageMetadata,
    };

    if (conversation) {
      // 更新现有会话
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          messages: {
            push: newMessage,
          },
          status: 'unread',
          lastMessageAt: new Date(),
          lastCustomerMessageAt: new Date(), // 更新客户最后消息时间（用于24小时窗口）
        },
      });
    } else {
      // 创建新会话
      conversation = await prisma.conversation.create({
        data: {
          customerId: customer.id,
          messages: [newMessage],
          status: 'unread',
          lastMessageAt: new Date(),
          lastCustomerMessageAt: new Date(), // 初始化客户最后消息时间
        },
      });
    }

    logger.info('Message saved to conversation', {
      conversationId: conversation.id,
      messageType,
    });

    // 4. 触发AI处理（这里可以调用AI服务自动回复）
    // 可选：根据配置决定是否自动回复
    // await processWithAI(customer.id, messageContent, conversation.id);

  } catch (error) {
    logger.error('Failed to handle incoming message', { error, message });
  }
}

export default router;
