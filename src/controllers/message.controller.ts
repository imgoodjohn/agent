import { Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';
import {
  validateMessageContent,
  trimConversationMessages,
} from '../utils/conversationMessages';
import { AIService } from '../services/ai/aiService';
import { WhatsAppSenderService } from '../services/whatsappSender.service';
import { getWebSocketService } from '../services/websocket.service';
import { WorkflowService } from '../services/workflow.service';

// Validation schemas
const sendMessageSchema = z.object({
  conversationId: z.string().uuid(),
  content: z.string().min(1),
  sender: z.enum(['agent', 'customer', 'ai']),
  context: z.any().optional(),
  tags: z.array(z.string()).optional(),
});

// 从最近客户消息采样，让 AI 判断目标语言
async function detectCustomerLanguage(messages: any[], aiService: AIService): Promise<string> {
  const samples = messages
    .filter((m: any) => m.from === 'customer' && m.content && !m.content?.startsWith('['))
    .slice(-5)
    .map((m: any) => m.content)
    .join('\n---\n');
  if (!samples.trim()) return 'en';
  return aiService.detectLanguage(samples);
}

// Send message to customer
export const sendMessage = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { conversationId, content, sender, context, tags } = sendMessageSchema.parse(req.body);

    const contentError = validateMessageContent(content);
    if (contentError) {
      throw new AppError(400, contentError);
    }

    // Get conversation
    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        customer: {
          select: { id: true, phoneNumber: true, name: true },
        },
      },
    });

    if (!conversation) {
      throw new AppError(404, t('errors.conversation_not_found'));
    }

    // 人工发送需先占用该会话，避免未接管就发消息导致状态不一致
    let assignedTo = conversation.assignedTo;
    if (sender === 'agent' && (!assignedTo || assignedTo === req.userId)) {
      assignedTo = req.userId!;
    } else if (sender === 'agent' && assignedTo !== req.userId) {
      throw new AppError(409, '该会话已被其他客服接管，请先切回或联系当前处理人');
    }

    const prevContext = (conversation.context as any) || {};
    const contextUpdate = sender === 'agent'
      ? { ...prevContext, aiHandling: false, requiresHuman: false }
      : prevContext;

    let sourceContent = content;
    let customerContent = content;
    let contentZh = content;
    let messageLanguage = 'zh';

    // 人工消息：保留客服输入的源语言，自动翻译出“客户语言”版本并通过 WhatsApp 发送
    if (sender === 'agent' && conversation.customer?.phoneNumber) {
      const aiService = new AIService('translation');
      const messages = (conversation.messages as any[]) || [];

      try {
        const targetLanguage = await detectCustomerLanguage(messages, aiService);
        const sourceLanguage = await aiService.detectLanguage(content);
        messageLanguage = targetLanguage;

        if (sourceLanguage !== targetLanguage) {
          const { translatedText } = await aiService.translateText(content, targetLanguage);
          customerContent = translatedText;
        }

        if (sourceLanguage === 'zh') {
          contentZh = content;
        } else {
          const { translatedText: zhText } = await aiService.translateText(content, 'zh');
          contentZh = zhText;
        }
      } catch (translationError: any) {
        logger.warn('Agent message translation failed, falling back to original content', { error: translationError.message, conversationId });
        customerContent = content;
        contentZh = content;
        messageLanguage = 'zh';
      }

      const senderService = new WhatsAppSenderService();
      const sendResult = await senderService.sendText(conversation.customer.phoneNumber, customerContent, conversation.lastCustomerMessageAt || undefined);
      if (!sendResult.sent && !sendResult.testMode) {
        const errorMessage = sendResult.reason === 'window_closed'
          ? 'WhatsApp 24-hour conversation window is closed; use a template message instead'
          : (sendResult.reason || 'Failed to send message');
        throw new AppError(400, errorMessage);
      }
    }

    // Append message to conversation
    const messages = (conversation.messages as any[]) || [];
    const newMessage: any = {
      id: randomUUID(),
      from: sender,
      content: sourceContent,
      customerContent,
      contentZh,
      language: messageLanguage,
      timestamp: new Date().toISOString(),
      context: context || {},
      tags: tags || [],
    };

    messages.push(newMessage);
    const trimmedMessages = trimConversationMessages(messages);

    // Update conversation
    const updateData: any = {
      messages: trimmedMessages as any,
      lastMessageAt: new Date(),
      status: sender === 'agent' ? 'read' : 'unread',
      assignedTo,
      context: contextUpdate,
    };
    if (sender === 'customer') {
      updateData.lastCustomerMessageAt = new Date();
    }
    const updatedConversation = await prisma.conversation.update({
      where: { id: conversationId },
      data: updateData,
      include: {
        customer: {
          select: {
            id: true,
            phoneNumber: true,
            name: true,
            tags: true,
          },
        },
      },
    });

    // 模拟客户消息时同步触发 message_received 工作流，便于测试
    if (sender === 'customer') {
      const workflowService = new WorkflowService();
      workflowService.trigger('message_received', {
        customerId: conversation.customerId,
        conversationId,
        orderId: prevContext.orderId,
        status: prevContext.orderStatus,
      }).catch((error: any) => logger.error('Workflow message_received trigger failed', { error: error.message, conversationId }));
    }

    // 实时广播给所有客服
    const wsService = getWebSocketService();
    if (wsService) {
      wsService.broadcastNewMessage(conversation.id, newMessage);
      wsService.broadcastConversationUpdate(conversation.id, {
        status: sender === 'agent' ? 'read' : 'unread',
        from: sender,
        assignedTo,
        aiHandling: contextUpdate.aiHandling,
        requiresHuman: contextUpdate.requiresHuman,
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
