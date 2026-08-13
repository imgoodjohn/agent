import { Response, NextFunction } from 'express';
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

// Validation schemas
const createConversationSchema = z.object({
  customerId: z.string().uuid(),
  messages: z.array(z.any()).optional(),
  context: z.any().optional(),
});

const listConversationsSchema = z.object({
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('20'),
  customerId: z.string().uuid().optional(),
});

// Create a new conversation
export const createConversation = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { customerId, messages, context } = createConversationSchema.parse(req.body);

    // Check if customer exists
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
    });

    if (!customer) {
      throw new AppError(404, t('errors.customer_not_found'));
    }

    // Validate and cap provided messages
    let messageList = messages || [];
    for (const message of messageList) {
      const contentError = validateMessageContent(message?.content);
      if (contentError) {
        throw new AppError(400, contentError);
      }
    }
    messageList = trimConversationMessages(messageList);

    // Derive timestamp fields from provided messages
    const lastMessage = messageList[messageList.length - 1];
    const lastCustomerMessage = [...messageList].reverse().find((m) => m.from === 'customer');

    // Create conversation
    const conversation = await prisma.conversation.create({
      data: {
        customerId,
        messages: messageList,
        context: context || {},
        lastMessageAt: lastMessage ? new Date(lastMessage.timestamp || Date.now()) : undefined,
        lastCustomerMessageAt: lastCustomerMessage ? new Date(lastCustomerMessage.timestamp || Date.now()) : undefined,
      },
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

    logger.info('Conversation created', {
      conversationId: conversation.id,
      customerId,
      userId: req.userId,
    });

    res.status(201).json({
      status: 'success',
      data: { conversation },
    });
  } catch (error) {
    return next(error);
  }
};

// Get conversation by ID
export const getConversationById = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;

    const conversation = await prisma.conversation.findUnique({
      where: { id },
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

    if (!conversation) {
      throw new AppError(404, t('errors.conversation_not_found'));
    }

    res.json({
      status: 'success',
      data: { conversation },
    });
  } catch (error) {
    return next(error);
  }
};

// List conversations with pagination
export const listConversations = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { page, limit, customerId } = listConversationsSchema.parse(req.query);

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const where = customerId ? { customerId } : {};

    const [conversations, total] = await Promise.all([
      prisma.conversation.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { lastMessageAt: 'desc' },
        select: {
          id: true,
          customerId: true,
          status: true,
          assignedTo: true,
          priority: true,
          context: true,
          lastMessageAt: true,
          lastCustomerMessageAt: true,
          createdAt: true,
          updatedAt: true,
          customer: {
            select: {
              id: true,
              phoneNumber: true,
              name: true,
              tags: true,
            },
          },
        },
      }),
      prisma.conversation.count({ where }),
    ]);

    res.json({
      status: 'success',
      data: {
        conversations,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum),
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

// Search messages within a specific conversation
export const searchMessages = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const { q } = z.object({ q: z.string().min(1) }).parse(req.query);

    const conversation = await prisma.conversation.findUnique({
      where: { id },
      select: { messages: true },
    });

    if (!conversation) {
      throw new AppError(404, t('errors.conversation_not_found'));
    }

    const lowerQ = q.toLowerCase();
    const messages = (conversation.messages as any[] || []).filter(
      (msg) =>
        msg.content?.toLowerCase().includes(lowerQ) ||
        msg.contentZh?.toLowerCase().includes(lowerQ) ||
        msg.from?.toLowerCase().includes(lowerQ)
    );

    res.json({
      status: 'success',
      data: { messages, total: messages.length },
    });
  } catch (error) {
    return next(error);
  }
};
