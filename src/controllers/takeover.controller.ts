import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/database';
import { logger } from '../utils/logger';
import { getWebSocketService } from '../services/websocket.service';

interface AuthRequest extends Request {
  userId?: string;
}

// Take over conversation (接管会话)
export const takeOverConversation = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({
        status: 'error',
        message: 'Unauthorized',
      });
    }

    // 检查会话是否已被接管
    const existingConversation = await prisma.conversation.findUnique({
      where: { id },
      select: { assignedTo: true, status: true },
    });

    if (existingConversation?.assignedTo && existingConversation.assignedTo !== userId) {
      return res.status(409).json({
        status: 'error',
        message: 'Conversation already taken by another agent',
      });
    }

    // 更新会话：分配给当前客服，状态改为 processing
    const conversation = await prisma.conversation.update({
      where: { id },
      data: {
        assignedTo: userId,
        status: 'processing',
      },
      include: {
        customer: {
          select: {
            phoneNumber: true,
            name: true,
            tags: true,
          },
        },
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    logger.info('Conversation taken over', {
      conversationId: id,
      userId,
      agentName: conversation.assignee?.name || conversation.assignee?.email,
    });

    // 广播：该会话已被接管
    const wsService = getWebSocketService();
    if (wsService) {
      // 通知所有客服：该会话已被接管（从待接管列表移除）
      wsService.broadcastConversationUpdate(id, {
        status: 'processing',
        assignedTo: userId,
        takenOver: true,
        agentName: conversation.assignee?.name || conversation.assignee?.email,
      });
    }

    res.json({
      status: 'success',
      data: { conversation },
    });
  } catch (error) {
    next(error);
  }
};
