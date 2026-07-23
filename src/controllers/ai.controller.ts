import { Request, Response } from 'express';
import { ChatService } from '../services/ai/chatService';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';
import { z } from 'zod';
import prisma from '../config/database';
import { getWebSocketService } from '../services/websocket.service';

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

      // 获取会话历史
      let conversationHistory: any[] = [];
      if (conversationId) {
        const conversation = await prisma.conversation.findUnique({
          where: { id: conversationId },
        });

        if (conversation?.messages) {
          conversationHistory = (conversation.messages as any[]).slice(-10); // 最近10条
        }
      }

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
        },
      };

      let conversation;
      if (conversationId) {
        // 更新现有会话
        conversation = await prisma.conversation.update({
          where: { id: conversationId },
          data: {
            messages: {
              push: [newMessage, replyMessage],
            },
            lastMessageAt: new Date(),
          },
        });
      } else {
        // 创建新会话
        conversation = await prisma.conversation.create({
          data: {
            customerId,
            messages: [newMessage, replyMessage],
            status: result.requiresHuman ? 'processing' : 'read',
            lastMessageAt: new Date(),
          },
        });
      }

      // 广播新消息
      const wsService = getWebSocketService();
      if (wsService) {
        wsService.broadcastNewMessage(conversation.id, replyMessage);
      }

      // 如果需要人工介入，更新会话状态并实时推送给所有客服
      if (result.requiresHuman && conversation.status !== 'processing') {
        conversation = await prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            status: 'processing',
            assignedTo: null, // 未分配，等待客服接管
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
            conversationId: conversation.id,
            customerId,
            reason: result.requiresHumanReason || 'unknown',
            confidence: result.confidence,
            customerPhone: conversation.customer?.phoneNumber,
            customerName: conversation.customer?.name,
            lastMessage: result.content.substring(0, 100), // 预览
            suggestedTags: result.suggestedTags,
          });

          // 同时更新会话状态
          wsService.broadcastConversationUpdate(conversation.id, {
            status: 'processing',
            reason: result.requiresHumanReason || 'unknown',
            confidence: result.confidence,
            needsHuman: true,
          });
        }

        logger.info('Conversation marked for human intervention', {
          conversationId: conversation.id,
          reason: result.requiresHumanReason,
          confidence: result.confidence,
        });
      }

      // 添加建议的标签
      if (result.suggestedTags && result.suggestedTags.length > 0) {
        const customer = await prisma.customer.findUnique({
          where: { id: customerId },
        });

        if (customer) {
          const currentTags = customer.tags || [];
          const newTags = result.suggestedTags.filter((tag) => !currentTags.includes(tag));

          if (newTags.length > 0) {
            await prisma.customer.update({
              where: { id: customerId },
              data: {
                tags: {
                  push: newTags,
                },
              },
            });
          }
        }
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
          suggestedTags: result.suggestedTags,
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

      // 获取会话历史
      let conversationHistory: any[] = [];
      if (conversationId) {
        const conversation = await prisma.conversation.findUnique({
          where: { id: conversationId },
        });

        if (conversation?.messages) {
          conversationHistory = (conversation.messages as any[]).slice(-10);
        }
      }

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

      let conversation;
      if (conversationId) {
        conversation = await prisma.conversation.update({
          where: { id: conversationId },
          data: {
            messages: {
              push: [voiceMessage, replyMessage],
            },
            lastMessageAt: new Date(),
          },
        });
      } else {
        conversation = await prisma.conversation.create({
          data: {
            customerId,
            messages: [voiceMessage, replyMessage],
            status: result.requiresHuman ? 'processing' : 'read',
            lastMessageAt: new Date(),
          },
        });
      }

      // 广播
      const wsService = getWebSocketService();
      if (wsService) {
        wsService.broadcastNewMessage(conversation.id, replyMessage);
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

      // 获取会话历史
      let conversationHistory: any[] = [];
      if (conversationId) {
        const conversation = await prisma.conversation.findUnique({
          where: { id: conversationId },
        });

        if (conversation?.messages) {
          conversationHistory = (conversation.messages as any[]).slice(-10);
        }
      }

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

      let conversation;
      if (conversationId) {
        conversation = await prisma.conversation.update({
          where: { id: conversationId },
          data: {
            messages: {
              push: [voiceMessage, replyMessage],
            },
            lastMessageAt: new Date(),
          },
        });
      } else {
        conversation = await prisma.conversation.create({
          data: {
            customerId,
            messages: [voiceMessage, replyMessage],
            status: result.requiresHuman ? 'processing' : 'read',
            lastMessageAt: new Date(),
          },
        });
      }

      // 广播
      const wsService = getWebSocketService();
      if (wsService) {
        wsService.broadcastNewMessage(conversation.id, replyMessage);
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
