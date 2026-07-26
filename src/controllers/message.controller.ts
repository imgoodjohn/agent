import { Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';
import { AIService } from '../services/ai/aiService';
import { WhatsAppSenderService } from '../services/whatsappSender.service';
import { getWebSocketService } from '../services/websocket.service';

// Validation schemas
const sendMessageSchema = z.object({
  conversationId: z.string().uuid(),
  content: z.string().min(1),
  sender: z.enum(['agent', 'customer', 'ai']),
  context: z.any().optional(),
  tags: z.array(z.string()).optional(),
});

// Send message to customer
export const sendMessage = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { conversationId, content, sender, context, tags } = sendMessageSchema.parse(req.body);

    // Get conversation
    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        customer: {
          select: { id: true, phoneNumber: true },
        },
      },
    });

    if (!conversation) {
      throw new AppError(404, t('errors.conversation_not_found'));
    }

    let finalContent = content;
    let contentZh = content;
    let messageLanguage = 'zh';

    // 人工消息自动翻译为客户语言，并保留中文翻译供后台显示
    if (sender === 'agent' && conversation.customer?.phoneNumber) {
      try {
        const aiService = new AIService('translation');
        const convContext = (conversation.context as any) || {};

        let targetLanguage = convContext.language;
        if (!targetLanguage) {
          const messages = (conversation.messages as any[]) || [];
          const lastCustomer = [...messages]
            .reverse()
            .find((m: any) => m.from === 'customer' && m.content);
          if (lastCustomer) {
            targetLanguage = await aiService.detectLanguage(lastCustomer.content);
          }
        }
        targetLanguage = targetLanguage || 'en';

        const sourceLanguage = await aiService.detectLanguage(content);
        messageLanguage = targetLanguage;

        if (sourceLanguage !== targetLanguage) {
          const { translatedText } = await aiService.translateText(content, targetLanguage);
          finalContent = translatedText;
        }

        if (targetLanguage === 'zh') {
          contentZh = finalContent;
        } else if (sourceLanguage === 'zh') {
          contentZh = content;
        } else {
          const { translatedText: zhText } = await aiService.translateText(content, 'zh');
          contentZh = zhText;
        }

        // 通过 WhatsApp 发送给客户
        const senderService = new WhatsAppSenderService();
        await senderService.sendText(conversation.customer.phoneNumber, finalContent);
      } catch (error: any) {
        logger.error('Agent message translation or send failed', {
          conversationId,
          error: error.message,
        });
      }
    }

    // Append message to conversation
    const messages = conversation.messages as any[];
    const newMessage = {
      id: randomUUID(),
      from: sender,
      content: finalContent,
      contentZh,
      language: messageLanguage,
      timestamp: new Date().toISOString(),
      context: context || {},
      tags: tags || [],
    };

    messages.push(newMessage);

    // Update conversation
    const updatedConversation = await prisma.conversation.update({
      where: { id: conversationId },
      data: {
        messages: messages as any,
        lastMessageAt: new Date(),
        status: sender === 'agent' ? 'read' : 'unread',
      },
      include: {
        customer: {
          select: {
            id: true,
            phoneNumber: true,
            tags: true,
          },
        },
      },
    });

    // 实时广播给所有客服
    const wsService = getWebSocketService();
    if (wsService) {
      wsService.broadcastNewMessage(conversation.id, newMessage);
      wsService.broadcastConversationUpdate(conversation.id, {
        status: sender === 'agent' ? 'read' : 'unread',
        from: sender,
      });
    }

    logger.info('Message sent', {
      conversationId,
      messageId: newMessage.id,
      sender,
      userId: req.userId,
    });

    res.status(201).json({
      status: 'success',
      data: {
        message: newMessage,
        conversation: updatedConversation,
      },
    });
  } catch (error) {
    return next(error);
  }
};
