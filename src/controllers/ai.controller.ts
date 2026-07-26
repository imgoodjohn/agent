import { Request, Response } from 'express';
import { ChatService } from '../services/ai/chatService';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';
import { z } from 'zod';
import prisma from '../config/database';
import { getWebSocketService } from '../services/websocket.service';

// 从 AI 工具调用结果中提取当前订单上下文，用于后续多轮对话
function extractOrderContext(toolCalls: any[] = []): { orderId?: string; orderStatus?: string } {
  const orderContext: { orderId?: string; orderStatus?: string } = {};
  for (const call of toolCalls) {
    if (call?.name === 'create_order' && call?.result?.success && call?.result?.data?.id) {
      orderContext.orderId = call.result.data.id;
      orderContext.orderStatus = call.result.data.status || orderContext.orderStatus;
    }
    if (call?.name === 'check_order_status' && call?.result?.success) {
      const data = call.result.data;
      const order = Array.isArray(data) ? data[0] : data;
      if (order?.id) {
        orderContext.orderId = order.id;
        orderContext.orderStatus = order.status || orderContext.orderStatus;
      }
    }
    if (call?.name === 'update_order_status' && call?.result?.success && call?.result?.data?.id) {
      orderContext.orderId = call.result.data.id;
      orderContext.orderStatus = call.result.data.status || orderContext.orderStatus;
    }
  }
  return orderContext;
}

function buildChatHistory(messages: any[]): any[] {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter((m) => (m.from === 'customer' || m.from === 'ai' || m.from === 'agent') && (m.content || m.contentZh || m.parts?.length))
    .slice(-10)
    .map((m) => {
      let content = m.customerContent || m.content || m.contentZh || '';
      if (m.parts && m.parts.length > 0) {
        content = m.parts
          .map((p: any) => {
            if (p.type === 'text') return p.content;
            if (p.type === 'voice') return `[voice] ${p.content || ''}`;
            if (p.type === 'image') {
              const caption = p.caption ? `[caption: ${p.caption}] ` : '';
              return `[image] ${caption}${p.content || ''}`;
            }
            if (p.type === 'document') return `[document] ${p.content || ''}`;
            return p.content || '';
          })
          .join('\n');
      }
      return {
        role: m.from === 'customer' ? 'user' : 'assistant',
        content,
      };
    });
}

const chatSchema = z.object({
  customerId: z.string(),
  message: z.string().min(1),
  conversationId: z.string().optional(),
  language: z.string().optional(), // 手动指定语言
});

const voiceSchema = z.object({
  customerId: z.string(),
  conversationId: z.string().optional(),
  language: z.string().optional(),
});

const whatsappVoiceSchema = z.object({
  customerId: z.string(),
  mediaId: z.string(), // WhatsApp 媒体ID
  conversationId: z.string().optional(),
  language: z.string().optional(),
});

class AIController {
  private chatService: ChatService;

  constructor() {
    this.chatService = new ChatService();
  }

  // 处理聊天消息
  chat = async (req: Request, res: Response): Promise<void> => {
    try {
      const validated = chatSchema.parse(req.body);
      const { customerId, message, conversationId, language } = validated;

      logger.info('Processing chat message', { customerId, conversationId, manualLanguage: language });

      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { phoneNumber: true, name: true },
      });
      if (!customer) {
        res.status(404).json({ status: 'error', message: 'Customer not found' });
        return;
      }

      // 获取或创建长期会话，并校验 conversationId 归属
      let conversation = null;
      if (conversationId) {
        conversation = await prisma.conversation.findUnique({
          where: { id: conversationId },
          select: { id: true, customerId: true, messages: true, context: true, lastMessageAt: true },
        });
        if (!conversation) {
          res.status(404).json({ status: 'error', message: 'Conversation not found' });
          return;
        }
        if (conversation.customerId !== customerId) {
          res.status(409).json({ status: 'error', message: 'Conversation does not belong to customer' });
          return;
        }
      } else {
        conversation = await prisma.conversation.findFirst({
          where: { customerId },
          orderBy: { lastMessageAt: 'desc' },
        });
      }

      const conversationHistory: any[] = buildChatHistory((conversation as any)?.messages || []);

      // 处理消息（支持手动指定语言）
      const result = await this.chatService.processText(customerId, message, conversationHistory, language);

      // 保存消息到数据库
      const newMessage = {
        id: `msg_${Date.now()}`,
        from: 'customer',
        content: message,
        language: result.language,
        timestamp: new Date().toISOString(),
      };

      const replyMessage = {
        id: `msg_${Date.now()}_reply`,
        from: 'ai',
        content: result.content,
        contentZh: result.contentZh,
        language: result.language,
        timestamp: new Date().toISOString(),
        metadata: {
          intent: result.intent,
          confidence: result.confidence,
          toolCallCount: result.toolCallCount,
          toolCalls: result.toolCalls,
        },
      };

      const prevContext = (conversation?.context as any) || {};
      const orderContext = extractOrderContext(result.toolCalls);
      const context = {
        ...prevContext,
        ...orderContext,
        aiHandling: !result.requiresHuman,
        requiresHuman: !!result.requiresHuman,
        reason: result.requiresHumanReason || '',
        language: result.language,
      };
      if (conversation) {
        // 更新现有会话
        const updatedMessages = ((conversation.messages as any[]) || []).slice();
        updatedMessages.push(newMessage, replyMessage);
        conversation = await prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            messages: updatedMessages as any,
            status: 'unread',
            lastMessageAt: new Date(),
            lastCustomerMessageAt: new Date(),
            context,
          },
        });
      } else {
        // 创建新会话
        conversation = await prisma.conversation.create({
          data: {
            customerId,
            messages: [newMessage, replyMessage],
            status: 'unread',
            lastMessageAt: new Date(),
            lastCustomerMessageAt: new Date(),
            context,
          },
        });
      }

      // 广播新消息
      const wsService = getWebSocketService();
      if (wsService) {
        wsService.broadcastNewMessage(conversation.id, replyMessage);
        wsService.broadcastConversationUpdate(conversation.id, {
          status: 'unread',
          aiHandling: !result.requiresHuman,
          requiresHuman: !!result.requiresHuman,
          reason: result.requiresHumanReason || '',
          language: result.language,
        });
      }

      // 如果需要人工介入，更新会话状态并实时推送给所有客服
      if (result.requiresHuman) {
        const prevContext2 = (conversation.context as any) || {};
        conversation = await prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            status: 'unread',
            assignedTo: null, // 未分配，等待客服接管
            context: { ...prevContext2, aiHandling: false, requiresHuman: true, reason: result.requiresHumanReason || '', language: result.language },
          },
          include: {
            customer: {
              select: {
                phoneNumber: true,
                name: true,
              },
            },
          },
        });

        if (wsService) {
          // 广播给所有在线客服：有新会话需要接管
          wsService.broadcastToAllAgents('conversation:needsHuman', {
            conversation,
            customerId,
            reason: result.requiresHumanReason || 'unknown',
            confidence: result.confidence,
            customerPhone: customer?.phoneNumber,
            customerName: customer?.name,
            lastMessage: result.content?.substring(0, 100) || '', // 预览
          });

          // 同时更新会话状态（已读/未读只用 unread/read，处理状态走 context）
          wsService.broadcastConversationUpdate(conversation.id, {
            status: 'unread',
            aiHandling: false,
            requiresHuman: true,
            reason: result.requiresHumanReason || 'unknown',
            confidence: result.confidence,
            language: result.language,
          });
        }

        logger.info('Conversation marked for human intervention', {
          conversationId: conversation.id,
          reason: result.requiresHumanReason,
          confidence: result.confidence,
        });
      }

      logger.info('Chat message processed', {
        conversationId: conversation.id,
        language: result.language,
        requiresHuman: result.requiresHuman,
      });

      res.json({
        status: 'success',
        data: {
          conversationId: conversation.id,
          reply: result.content,
          replyZh: result.contentZh,
          message: replyMessage,
          language: result.language,
          requiresHuman: result.requiresHuman,
          confidence: result.confidence,
        },
      });
    } catch (error: any) {
      logger.error('Chat processing failed', { error: error.message });
      res.status(400).json({
        status: 'error',
        message: t('errors.internal_server_error'),
      });
    }
  };

  // 处理语音消息（直接上传）
  voiceMessage = async (req: Request, res: Response): Promise<void> => {
    try {
      const validated = voiceSchema.parse(req.body);
      const { customerId, conversationId, language } = validated;

      if (!req.file) {
        res.status(400).json({
          status: 'error',
          message: 'No audio file provided',
        });
        return;
      }

      logger.info('Processing voice message', { customerId, conversationId });

      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { phoneNumber: true, name: true },
      });
      if (!customer) {
        res.status(404).json({ status: 'error', message: 'Customer not found' });
        return;
      }

      // 获取或创建长期会话，并校验 conversationId 归属
      let conversation: any = null;
      if (conversationId) {
        conversation = await prisma.conversation.findUnique({
          where: { id: conversationId },
          select: { id: true, customerId: true, messages: true, context: true, lastMessageAt: true },
        });
        if (!conversation) {
          res.status(404).json({ status: 'error', message: 'Conversation not found' });
          return;
        }
        if (conversation.customerId !== customerId) {
          res.status(409).json({ status: 'error', message: 'Conversation does not belong to customer' });
          return;
        }
      } else {
        conversation = await prisma.conversation.findFirst({
          where: { customerId },
          orderBy: { lastMessageAt: 'desc' },
        });
      }
      const conversationHistory: any[] = buildChatHistory((conversation as any)?.messages || []);

      // 处理语音消息
      const result = await this.chatService.handleVoiceMessage(
        customerId,
        req.file.buffer,
        req.file.mimetype,
        conversationHistory,
        language
      );

      // 保存消息
      const voiceMessage = {
        id: `msg_${Date.now()}`,
        from: 'customer',
        type: 'voice',
        content: result.originalText || result.content, // 转录的原文文本
        contentZh: result.originalTextZh,
        language: result.language,
        timestamp: new Date().toISOString(),
        metadata: {
          confidence: result.confidence,
        },
      };

      const replyMessage = {
        id: `msg_${Date.now()}_reply`,
        from: 'ai',
        content: result.content,
        contentZh: result.contentZh,
        language: result.language,
        timestamp: new Date().toISOString(),
      };

      const prevContext = (conversation?.context as any) || {};
      const orderContext = extractOrderContext(result.toolCalls);
      const context = {
        ...prevContext,
        ...orderContext,
        aiHandling: !result.requiresHuman,
        requiresHuman: !!result.requiresHuman,
        reason: result.requiresHumanReason || '',
        language: result.language,
      };

      const includeCustomer = {
        customer: {
          select: {
            phoneNumber: true,
            name: true,
          },
        },
      };

      if (conversation) {
        const updatedMessages = ((conversation.messages as any[]) || []).slice();
        updatedMessages.push(voiceMessage, replyMessage);
        conversation = await prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            messages: updatedMessages as any,
            status: 'unread',
            lastMessageAt: new Date(),
            lastCustomerMessageAt: new Date(),
            context,
          },
          include: includeCustomer,
        });
      } else {
        conversation = await prisma.conversation.create({
          data: {
            customerId,
            messages: [voiceMessage, replyMessage],
            status: 'unread',
            lastMessageAt: new Date(),
            lastCustomerMessageAt: new Date(),
            context,
          },
          include: includeCustomer,
        });
      }

      // 广播
      const wsService = getWebSocketService();
      if (wsService) {
        wsService.broadcastNewMessage(conversation.id, replyMessage);
        wsService.broadcastConversationUpdate(conversation.id, {
          status: 'unread',
          ...context,
        });
        if (result.requiresHuman) {
          wsService.broadcastToAllAgents('conversation:needsHuman', {
            conversation,
            customerId,
            reason: result.requiresHumanReason || 'unknown',
            confidence: result.confidence,
            customerPhone: customer?.phoneNumber,
            customerName: customer?.name,
            lastMessage: result.content?.substring(0, 100) || '',
          });
        }
      }

      logger.info('Voice message processed', { conversationId: conversation.id });

      res.json({
        status: 'success',
        data: {
          conversationId: conversation.id,
          originalText: result.originalText,
          originalTextZh: result.originalTextZh,
          reply: result.content,
          replyZh: result.contentZh,
          language: result.language,
          confidence: result.confidence,
          message: replyMessage,
        },
      });
    } catch (error: any) {
      logger.error('Voice processing failed', { error: error.message });
      res.status(400).json({
        status: 'error',
        message: t('errors.internal_server_error'),
      });
    }
  };

  // 处理 WhatsApp 语音消息（从 webhook）
  whatsappVoiceMessage = async (req: Request, res: Response): Promise<void> => {
    try {
      const validated = whatsappVoiceSchema.parse(req.body);
      const { customerId, mediaId, conversationId, language } = validated;

      logger.info('Processing WhatsApp voice message', { customerId, mediaId, conversationId });

      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { phoneNumber: true, name: true },
      });
      if (!customer) {
        res.status(404).json({ status: 'error', message: 'Customer not found' });
        return;
      }

      // 获取或创建长期会话，并校验 conversationId 归属
      let conversation: any = null;
      if (conversationId) {
        conversation = await prisma.conversation.findUnique({
          where: { id: conversationId },
          select: { id: true, customerId: true, messages: true, context: true, lastMessageAt: true },
        });
        if (!conversation) {
          res.status(404).json({ status: 'error', message: 'Conversation not found' });
          return;
        }
        if (conversation.customerId !== customerId) {
          res.status(409).json({ status: 'error', message: 'Conversation does not belong to customer' });
          return;
        }
      } else {
        conversation = await prisma.conversation.findFirst({
          where: { customerId },
          orderBy: { lastMessageAt: 'desc' },
        });
      }
      const conversationHistory: any[] = buildChatHistory((conversation as any)?.messages || []);

      // 处理 WhatsApp 语音消息
      const result = await this.chatService.handleVoiceMessageFromWebhook(
        customerId,
        mediaId,
        conversationHistory,
        language
      );

      // 保存消息
      const voiceMessage = {
        id: `msg_${Date.now()}`,
        from: 'customer',
        type: 'voice',
        content: result.originalText || result.content, // 转录原文
        contentZh: result.originalTextZh,
        audioUrl: result.audioUrl, // 音频文件URL（供客服播放）
        language: result.language,
        timestamp: new Date().toISOString(),
        metadata: {
          confidence: result.confidence,
        },
      };

      const replyMessage = {
        id: `msg_${Date.now()}_reply`,
        from: 'ai',
        content: result.content,
        contentZh: result.contentZh,
        language: result.language,
        timestamp: new Date().toISOString(),
      };

      const prevContext = (conversation?.context as any) || {};
      const orderContext = extractOrderContext(result.toolCalls);
      const context = {
        ...prevContext,
        ...orderContext,
        aiHandling: !result.requiresHuman,
        requiresHuman: !!result.requiresHuman,
        reason: result.requiresHumanReason || '',
        language: result.language,
      };

      const includeCustomer = {
        customer: {
          select: {
            phoneNumber: true,
            name: true,
          },
        },
      };

      if (conversation) {
        const updatedMessages = ((conversation.messages as any[]) || []).slice();
        updatedMessages.push(voiceMessage, replyMessage);
        conversation = await prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            messages: updatedMessages as any,
            status: 'unread',
            lastMessageAt: new Date(),
            lastCustomerMessageAt: new Date(),
            context,
          },
          include: includeCustomer,
        });
      } else {
        conversation = await prisma.conversation.create({
          data: {
            customerId,
            messages: [voiceMessage, replyMessage],
            status: 'unread',
            lastMessageAt: new Date(),
            lastCustomerMessageAt: new Date(),
            context,
          },
          include: includeCustomer,
        });
      }

      // 广播
      const wsService = getWebSocketService();
      if (wsService) {
        wsService.broadcastNewMessage(conversation.id, replyMessage);
        wsService.broadcastConversationUpdate(conversation.id, {
          status: 'unread',
          ...context,
        });
        if (result.requiresHuman) {
          wsService.broadcastToAllAgents('conversation:needsHuman', {
            conversation,
            customerId,
            reason: result.requiresHumanReason || 'unknown',
            confidence: result.confidence,
            customerPhone: customer?.phoneNumber,
            customerName: customer?.name,
            lastMessage: result.content?.substring(0, 100) || '',
          });
        }
      }

      logger.info('WhatsApp voice message processed', {
        conversationId: conversation.id,
        audioUrl: result.audioUrl,
      });

      res.json({
        status: 'success',
        data: {
          conversationId: conversation.id,
          originalText: result.originalText,
          originalTextZh: result.originalTextZh,
          reply: result.content,
          replyZh: result.contentZh,
          audioUrl: result.audioUrl,
          language: result.language,
          confidence: result.confidence,
          message: replyMessage,
        },
      });
    } catch (error: any) {
      logger.error('WhatsApp voice processing failed', { error: error.message });
      res.status(400).json({
        status: 'error',
        message: t('errors.internal_server_error'),
      });
    }
  };
}

export default new AIController();
