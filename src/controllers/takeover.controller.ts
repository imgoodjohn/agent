import { Request, Response, NextFunction } from 'express';
import prisma from '../config/database';
import { t } from '../utils/i18n';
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
        message: t('errors.unauthorized'),
      });
    }

    // 原子性更新：只有 assigned_to 为空或已属于自己时才能接管
    const updated = await prisma.$queryRawUnsafe<
      { id: string; customer_id: string; assigned_to: string; status: string; updated_at: Date }[]
    >(
      `UPDATE "conversations" SET "assigned_to" = $1, "status" = 'read', "updated_at" = NOW() WHERE "id" = $2 AND ("assigned_to" IS NULL OR "assigned_to" = $1) RETURNING "id", "customer_id", "assigned_to", "status", "updated_at"`,
      userId,
      id
    );

    if (!updated || updated.length === 0) {
      return res.status(409).json({
        status: 'error',
        message: t('errors.conversation_already_taken'),
      });
    }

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
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    if (!conversation) {
      return res.status(404).json({
        status: 'error',
        message: t('errors.conversation_not_found'),
      });
    }

    // 记录接管日志并增加接手次数
    await prisma.$transaction([
      prisma.takeoverLog.create({
        data: {
          userId,
          conversationId: id,
          customerId: conversation.customerId,
        },
      }),
      prisma.user.update({
        where: { id: userId },
        data: { takeoverCount: { increment: 1 } },
      }),
    ]);

    const existing = await prisma.conversation.findUnique({
      where: { id },
      select: { context: true },
    });
    const prevContext = (existing?.context as any) || {};
    await prisma.conversation.update({
      where: { id },
      data: {
        context: { ...prevContext, aiHandling: false, requiresHuman: false },
      },
    });

    const agentName = conversation.assignee?.name || conversation.assignee?.email;

    logger.info('Conversation taken over', {
      conversationId: id,
      userId,
      agentName,
    });

    // 广播：该会话已被接管
    const wsService = getWebSocketService();
    if (wsService) {
      // 通知所有客服：该会话已被接管（从待接管列表移除）
      wsService.broadcastConversationUpdate(id, {
        status: 'read',
        assignedTo: userId,
        aiHandling: false,
        requiresHuman: false,
        takenOver: true,
        agentName,
      });

      // 通知接管者本人
      wsService.notifyAssignment(userId, conversation);
    }

    res.json({
      status: 'success',
      data: { conversation },
    });
  } catch (error) {
    return next(error);
  }
};
