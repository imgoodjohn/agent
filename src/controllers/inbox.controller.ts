import { Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';
import { serializeDecimals } from '../utils/serialize';

// Validation schemas
const listConversationsSchema = z.object({
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('20'),
  status: z.enum(['unread', 'read', 'processing', 'resolved', 'all']).optional(),
  assignedTo: z.string().uuid().optional(),
  priority: z.string().optional(),
  search: z.string().optional(), // 全文搜索：客户手机号、姓名、消息内容
  tags: z.string().optional(), // 逗号分隔的标签
  startDate: z.string().optional(), // 时间区间开始
  endDate: z.string().optional(), // 时间区间结束
  sortBy: z.enum(['lastMessageAt', 'createdAt', 'priority']).optional().default('lastMessageAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
});

const updateConversationStatusSchema = z.object({
  status: z.enum(['unread', 'read', 'processing', 'resolved']),
});

const assignConversationSchema = z.object({
  assignedTo: z.string().uuid().nullable(),
});

const updatePrioritySchema = z.object({
  priority: z.number().min(0).max(5),
});

// List conversations with filters
export const listConversations = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const {
      page,
      limit,
      status,
      assignedTo,
      priority,
      search,
      tags,
      startDate,
      endDate,
      sortBy,
      sortOrder,
    } = listConversationsSchema.parse(req.query);

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    // Build where clause
    const where: any = {};

    if (status && status !== 'all') {
      where.status = status;
    }

    if (assignedTo) {
      where.assignedTo = assignedTo;
    }

    if (priority) {
      where.priority = parseInt(priority);
    }

    // 全文搜索：客户信息或消息内容
    if (search) {
      where.OR = [
        {
          customer: {
            OR: [
              { phoneNumber: { contains: search } },
              { name: { contains: search } },
              { email: { contains: search } },
            ],
          },
        },
      ];
    }

    // 标签筛选
    if (tags) {
      const tagList = tags.split(',').map(t => t.trim());
      where.customer = {
        ...where.customer,
        tags: { hasSome: tagList },
      };
    }

    // 时间区间筛选
    if (startDate || endDate) {
      where.lastMessageAt = {};
      if (startDate) {
        where.lastMessageAt.gte = new Date(startDate);
      }
      if (endDate) {
        where.lastMessageAt.lte = new Date(endDate);
      }
    }

    // Build order by
    const orderBy: any = {};
    orderBy[sortBy] = sortOrder;

    let [conversations, total] = await Promise.all([
      prisma.conversation.findMany({
        where,
        skip,
        take: limitNum,
        orderBy,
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
              avatar: true,
            },
          },
        },
      }),
      prisma.conversation.count({ where }),
    ]);

    // 在应用层过滤消息内容（Prisma不支持JSON字段全文搜索）
    if (search) {
      conversations = conversations.filter((conv) => {
        const messages = conv.messages as any[];
        return messages.some((msg) =>
          msg.content?.toLowerCase().includes(search.toLowerCase()) ||
          msg.contentZh?.toLowerCase().includes(search.toLowerCase())
        );
      });
      // 重新计算总数
      total = conversations.length;
    }

    // 统计各状态数量
    const stats = await prisma.conversation.groupBy({
      by: ['status'],
      _count: true,
    });

    // 计算24小时窗口状态
    const now = new Date();
    const conversationsWithWindow = conversations.map(conv => {
      const lastCustomerMsg = conv.lastCustomerMessageAt;
      const is24HourWindowOpen = lastCustomerMsg
        ? (now.getTime() - new Date(lastCustomerMsg).getTime()) < 24 * 60 * 60 * 1000
        : false;

      return {
        ...conv,
        is24HourWindowOpen, // Meta 24小时窗口是否开放
        canSendFreeMessage: is24HourWindowOpen, // 是否可以发送自由消息（非模板）
      };
    });

    res.json({
      status: 'success',
      data: {
        conversations: conversationsWithWindow,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum),
        },
        stats: stats.reduce((acc, item) => {
          acc[item.status] = item._count;
          return acc;
        }, {} as Record<string, number>),
      },
    });
  } catch (error) {
    return next(error);
  }
};

// Update conversation status
export const updateConversationStatus = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const { status } = updateConversationStatusSchema.parse(req.body);

    const conversation = await prisma.conversation.update({
      where: { id },
      data: { status },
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

    logger.info('Conversation status updated', {
      conversationId: id,
      status,
      userId: req.userId,
    });

    // TODO: 通过 WebSocket 通知其他客服

    res.json({
      status: 'success',
      data: { conversation },
    });
  } catch (error) {
    return next(error);
  }
};

// Assign conversation to agent
export const assignConversation = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const { assignedTo } = assignConversationSchema.parse(req.body);

    // 验证用户存在
    if (assignedTo) {
      const user = await prisma.user.findUnique({
        where: { id: assignedTo },
      });
      if (!user) {
        throw new AppError(404, t('errors.user_not_found'));
      }
    }

    const conversation = await prisma.conversation.update({
      where: { id },
      data: { assignedTo },
      include: {
        customer: {
          select: {
            id: true,
            phoneNumber: true,
            tags: true,
          },
        },
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
      },
    });

    logger.info('Conversation assigned', {
      conversationId: id,
      assignedTo,
      assignedBy: req.userId,
    });

    // TODO: 通过 WebSocket 通知被分配的客服

    res.json({
      status: 'success',
      data: { conversation },
    });
  } catch (error) {
    return next(error);
  }
};

// Update conversation priority
export const updateConversationPriority = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const { priority } = updatePrioritySchema.parse(req.body);

    const conversation = await prisma.conversation.update({
      where: { id },
      data: { priority },
    });

    logger.info('Conversation priority updated', {
      conversationId: id,
      priority,
      userId: req.userId,
    });

    res.json({
      status: 'success',
      data: { conversation },
    });
  } catch (error) {
    return next(error);
  }
};

// Get conversation statistics
export const getConversationStats = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.query.userId as string | undefined;

    const where = userId ? { assignedTo: userId } : {};

    const [
      totalCount,
      statusStats,
      priorityStats,
      todayCount,
    ] = await Promise.all([
      prisma.conversation.count({ where }),
      prisma.conversation.groupBy({
        by: ['status'],
        where,
        _count: true,
      }),
      prisma.conversation.groupBy({
        by: ['priority'],
        where,
        _count: true,
      }),
      prisma.conversation.count({
        where: {
          ...where,
          createdAt: {
            gte: new Date(new Date().setHours(0, 0, 0, 0)),
          },
        },
      }),
    ]);

    res.json({
      status: 'success',
      data: {
        total: totalCount,
        today: todayCount,
        byStatus: statusStats.reduce((acc, item) => {
          acc[item.status] = item._count;
          return acc;
        }, {} as Record<string, number>),
        byPriority: priorityStats.reduce((acc, item) => {
          acc[item.priority] = item._count;
          return acc;
        }, {} as Record<number, number>),
      },
    });
  } catch (error) {
    return next(error);
  }
};

// Batch update conversations
export const batchUpdateConversations = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { conversationIds, action, value } = z.object({
      conversationIds: z.array(z.string().uuid()),
      action: z.enum(['status', 'assignedTo', 'priority']),
      value: z.any(),
    }).parse(req.body);

    const updateData: any = {};
    updateData[action] = value;

    const result = await prisma.conversation.updateMany({
      where: {
        id: { in: conversationIds },
      },
      data: updateData,
    });

    logger.info('Batch conversations updated', {
      count: result.count,
      action,
      userId: req.userId,
    });

    res.json({
      status: 'success',
      data: { count: result.count },
    });
  } catch (error) {
    return next(error);
  }
};

// Update internal notes
export const updateInternalNotes = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const { notes } = z.object({
      notes: z.string().max(5000),
    }).parse(req.body);

    const conversation = await prisma.conversation.update({
      where: { id },
      data: { internalNotes: notes },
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

    logger.info('Internal notes updated', {
      conversationId: id,
      userId: req.userId,
      notesLength: notes.length,
    });

    res.json({
      status: 'success',
      data: { conversation },
    });
  } catch (error) {
    return next(error);
  }
};

// Switch back to AI mode
export const switchToAI = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;

    const conversation = await prisma.conversation.update({
      where: { id },
      data: {
        status: 'read',
        assignedTo: null, // 取消人工分配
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

    logger.info('Conversation switched to AI mode', {
      conversationId: id,
      userId: req.userId,
    });

    res.json({
      status: 'success',
      data: { conversation },
      message: t('common:switched_to_ai'),
    });
  } catch (error) {
    return next(error);
  }
};

// Get customer orders (for jumping to order system)
export const getCustomerOrders = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { customerId } = req.params;

    const orders = await prisma.order.findMany({
      where: { customerId },
      include: {
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                price: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      status: 'success',
      data: { orders: serializeDecimals(orders) },
    });
  } catch (error) {
    return next(error);
  }
};
