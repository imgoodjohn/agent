import { Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';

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
    });

    if (!conversation) {
      throw new AppError(404, t('errors.conversation_not_found'));
    }

    // Append message to conversation
    const messages = conversation.messages as any[];
    const newMessage = {
      id: randomUUID(),
      content,
      sender,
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
