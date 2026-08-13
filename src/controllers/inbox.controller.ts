import { Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';
import { serializeDecimals } from '../utils/serialize';
import { getWebSocketService } from '../services/websocket.service';


// Validation schemas
const listConversationsSchema = z.object({
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('20'),
  status: z.enum(['unread', 'read', 'processing', 'all']).optional(),
  assignedTo: z.string().uuid().optional(),
  priority: z.string().optional(),
  search: z.string().optional(), // 全文搜索：客户手机号、姓名、消息内容
  tags: z.string().optional(), // 逗号分隔的标签
  phone: z.string().optional(), // 客户手机号
  sku: z.string().optional(), // 客户标签中的 SKU
  intent: z.string().optional(), // 客户标签中的意向等级
  time: z.string().optional(), // 客户标签中的时间区间
  startDate: z.string().optional(), // 时间区间开始
  endDate: z.string().optional(), // 时间区间结束
  sortBy: z.enum(['lastMessageAt', 'createdAt', 'priority']).optional().default('lastMessageAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
});

const updateConversationStatusSchema = z.object({
  status: z.enum(['unread', 'read', 'processing']),
});

const assignConversationSchema = z.object({
  assignedTo: z.string().uuid().nullable(),
});

const updatePrioritySchema = z.object({
  priority: z.number().min(0).max(5),
});

const searchConversationsSchema = z.object({
  q: z.string().optional(),
  phone: z.string().optional(),
  sku: z.string().optional(),
  intent: z.string().optional(),
  time: z.string().optional(),
  tags: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  status: z.enum(['unread', 'read', 'processing', 'all']).optional(),
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('20'),
});

// Resolve tag ids from a prefix filter (e.g. sku:DEMO, intent:hot_lead)
async function resolvePrefixTagIds(prefix: string, value: string): Promise<string[]> {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return [];

  const tags = await prisma.tag.findMany({
    where: {
      AND: [
        { id: { startsWith: `${prefix}:`, mode: 'insensitive' } },
        { id: { contains: normalized, mode: 'insensitive' } },
      ],
    },
    select: { id: true },
  });

  return tags.map((t) => t.id);
}

// Build customer tag filter conditions
async function buildTagFilterConditions(
  tags?: string,
  sku?: string,
  intent?: string,
  time?: string
): Promise<any[]> {
  const conditions: any[] = [];

  if (tags) {
    const tagList = tags.split(',').map((t) => t.trim()).filter(Boolean);
    if (tagList.length) conditions.push({ tags: { hasSome: tagList } });
  }

  for (const [prefix, value] of [
    ['sku', sku],
    ['intent', intent],
    ['time', time],
  ] as const) {
    if (!value) continue;
    const ids = await resolvePrefixTagIds(prefix, value);
    if (ids.length === 0) {
      // no matching tags -> force empty result
      conditions.push({ id: '00000000-0000-0000-0000-000000000000' });
    } else {
      conditions.push({ tags: { hasSome: ids } });
    }
  }

  return conditions;
}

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
      phone,
      sku,
      intent,
      time,
      startDate,
      endDate,
      sortBy,
      sortOrder,
    } = listConversationsSchema.parse(req.query);

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);

    const skip = (pageNum - 1) * limitNum;

    const baseWhere: any = {};

    if (status && status !== 'all') {
      baseWhere.status = status;
    }

    if (assignedTo) {
      baseWhere.assignedTo = assignedTo;
    }

    if (priority) {
      baseWhere.priority = parseInt(priority);
    }

    // 时间区间筛选
    if (startDate || endDate) {
      baseWhere.lastMessageAt = {};
      if (startDate) baseWhere.lastMessageAt.gte = new Date(startDate);
      if (endDate) baseWhere.lastMessageAt.lte = new Date(endDate);
    }

    const topAnd: any[] = [baseWhere];

    // 客户手机号 / 客户信息 / 备注 / 消息内容搜索
    const customerOr: any[] = [];
    if (search) {
      customerOr.push(
        { phoneNumber: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { notes: { contains: search, mode: 'insensitive' } } // 备注全文检索
      );
    }
    if (phone) {
      customerOr.push({ phoneNumber: { contains: phone, mode: 'insensitive' } });
    }

    const tagConditions = await buildTagFilterConditions(tags, sku, intent, time);

    if (tagConditions.length) {
      topAnd.push({ customer: { AND: tagConditions } });
    }

    // 消息内容搜索使用 raw SQL 预过滤 conversation ids，再与客户信息做 OR
    let messageConversationIds: string[] | undefined;
    if (search) {
      const searchLower = search.toLowerCase();
      const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT DISTINCT id
        FROM "conversations"
        WHERE messages::text ILIKE ${`%${searchLower}%`}
      `;
      messageConversationIds = rows.map((r: any) => r.id);
    }

    if (customerOr.length || messageConversationIds?.length) {
      const orConditions: any[] = [];
      if (customerOr.length) orConditions.push({ customer: { OR: customerOr } });
      if (messageConversationIds?.length) orConditions.push({ id: { in: messageConversationIds } });
      topAnd.push({ OR: orConditions });
    } else if (search && !messageConversationIds?.length) {
      // search text provided but neither customer nor messages matched
      topAnd.push({ id: '00000000-0000-0000-0000-000000000000' });
    }

    const where = topAnd.length > 1 ? { AND: topAnd } : baseWhere;

    const orderBy: any = {};
    orderBy[sortBy] = sortOrder;

    const [conversations, total, stats] = await Promise.all([
      prisma.conversation.findMany({
        where,
        skip,
        take: limitNum,
        orderBy,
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
      prisma.conversation.groupBy({
        by: ['status'],
        _count: true,
      }),
    ]);

    // 计算24小时窗口状态
    const now = new Date();
    const conversationsWithWindow = conversations.map((conv) => {
      const lastCustomerMsg = conv.lastCustomerMessageAt;
      const is24HourWindowOpen = lastCustomerMsg
        ? now.getTime() - new Date(lastCustomerMsg).getTime() < 24 * 60 * 60 * 1000
        : false;

      return {
        ...conv,
        is24HourWindowOpen,
        canSendFreeMessage: is24HourWindowOpen,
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

    const existing = await prisma.conversation.findUnique({
      where: { id },
      select: { messages: true },
    });
    if (!existing) {
      throw new AppError(404, t('errors.conversation_not_found'));
    }

    const updatedMessages =
      existing.messages && Array.isArray(existing.messages)
        ? existing.messages.map((m: any) => ({
            ...m,
            read: m.from === 'customer' ? true : m.read,
          }))
        : undefined;

    const conversation = await prisma.conversation.update({
      where: { id },
      data: { status, messages: updatedMessages },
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

    logger.info('Conversation status updated', {
      conversationId: id,
      status,
      userId: req.userId,
    });

    const ws = getWebSocketService();
    if (ws) {
      ws.broadcastConversationUpdate(id, { status });
    }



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

    // 验证用户存在且有效
    if (assignedTo) {
      const user = await prisma.user.findUnique({
        where: { id: assignedTo },
        select: { isActive: true },
      });
      if (!user || !user.isActive) {
        throw new AppError(404, t('errors.user_not_found'));
      }
    }

    const existing = await prisma.conversation.findUnique({
      where: { id },
      select: { context: true },
    });
    if (!existing) {
      throw new AppError(404, t('errors.conversation_not_found'));
    }
    const prevContext = (existing.context as any) || {};

    const conversation = await prisma.conversation.update({
      where: { id },
      data: {
        assignedTo,
        status: assignedTo ? 'unread' : prevContext.status || 'unread',
        context: { ...prevContext, aiHandling: assignedTo ? false : true, requiresHuman: false, assignedBy: 'manual' },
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

    const ws = getWebSocketService();
    if (ws) {
      if (assignedTo) {
        ws.notifyAssignment(assignedTo, conversation);
      }
      ws.broadcastConversationUpdate(id, {
        assignedTo,
        status: conversation.status,
        aiHandling: assignedTo ? false : true,
        requiresHuman: false,
      });
    }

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

    const existing = await prisma.conversation.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(404, t('errors.conversation_not_found'));
    }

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

    let count = 0;

    if (action === 'assignedTo') {
      const assignedTo = value === null ? null : z.string().uuid().parse(value);
      if (assignedTo) {
        const user = await prisma.user.findUnique({ where: { id: assignedTo }, select: { isActive: true } });
        if (!user || !user.isActive) {
          throw new AppError(404, t('errors.user_not_found'));
        }
      }
      const conversations = await prisma.conversation.findMany({
        where: { id: { in: conversationIds } },
        select: { id: true, context: true },
      });
      await prisma.$transaction(
        conversations.map((c) => {
          const prevContext = (c.context as any) || {};
          return prisma.conversation.update({
            where: { id: c.id },
            data: {
              assignedTo,
              status: 'unread',
              context: { ...prevContext, aiHandling: assignedTo ? false : true, requiresHuman: false, assignedBy: 'batch' },
            },
          });
        })
      );
      count = conversations.length;
    } else {
      let updateData: any;
      if (action === 'status') {
        updateData = { status: z.enum(['unread', 'read', 'processing']).parse(value) };
      } else {
        updateData = { priority: z.number().min(0).max(5).parse(value) };
      }
      const result = await prisma.conversation.updateMany({
        where: { id: { in: conversationIds } },
        data: updateData,
      });
      count = result.count;
    }

    logger.info('Batch conversations updated', {
      count,
      action,
      userId: req.userId,
    });

    res.json({
      status: 'success',
      data: { count },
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

    const existing = await prisma.conversation.findUnique({
      where: { id },
      select: { context: true },
    });
    if (!existing) {
      throw new AppError(404, t('errors.conversation_not_found'));
    }
    const prevContext = (existing.context as any) || {};

    const conversation = await prisma.conversation.update({
      where: { id },
      data: {
        status: 'read',
        assignedTo: null, // 取消人工分配
        context: { ...prevContext, aiHandling: true, requiresHuman: false },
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

    const ws = getWebSocketService();
    if (ws) {
      ws.broadcastConversationUpdate(id, {
        status: 'read',
        assignedTo: null,
        aiHandling: true,
        requiresHuman: false,
      });
    }

    res.json({
      status: 'success',
      data: { conversation },
      message: t('common:switched_to_ai'),
    });
  } catch (error) {
    return next(error);
  }
};

// Global search across conversations and messages
export const searchConversations = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const {
      q,
      phone,
      sku,
      intent,
      time,
      tags,
      startDate,
      endDate,
      status,
      page,
      limit,
    } = searchConversationsSchema.parse(req.query);

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);

    const skip = (pageNum - 1) * limitNum;

    const baseWhere: any = {};
    if (status && status !== 'all') baseWhere.status = status;

    if (startDate || endDate) {
      baseWhere.lastMessageAt = {};
      if (startDate) baseWhere.lastMessageAt.gte = new Date(startDate);
      if (endDate) baseWhere.lastMessageAt.lte = new Date(endDate);
    }

    const topAnd: any[] = [baseWhere];

    const customerOr: any[] = [];
    if (q) {
      customerOr.push(
        { phoneNumber: { contains: q, mode: 'insensitive' } },
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { notes: { contains: q, mode: 'insensitive' } } // 备注全文检索
      );
    }
    if (phone) {
      customerOr.push({ phoneNumber: { contains: phone, mode: 'insensitive' } });
    }

    const tagConditions = await buildTagFilterConditions(tags, sku, intent, time);
    if (tagConditions.length) {
      topAnd.push({ customer: { AND: tagConditions } });
    }

    let messageIds: string[] | undefined;
    if (q) {
      const searchLower = q.toLowerCase();
      const rows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT DISTINCT id
        FROM "conversations"
        WHERE messages::text ILIKE ${`%${searchLower}%`}
      `;
      messageIds = rows.map((r: any) => r.id);
    }

    if (customerOr.length || messageIds?.length) {
      const orConditions: any[] = [];
      if (customerOr.length) orConditions.push({ customer: { OR: customerOr } });
      if (messageIds?.length) orConditions.push({ id: { in: messageIds } });
      topAnd.push({ OR: orConditions });
    } else if (q && !messageIds?.length) {
      topAnd.push({ id: '00000000-0000-0000-0000-000000000000' });
    }

    const where = topAnd.length > 1 ? { AND: topAnd } : baseWhere;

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
            select: { id: true, phoneNumber: true, name: true, tags: true },
          },
          assignee: {
            select: { id: true, name: true, email: true, avatar: true },
          },
        },
      }),
      prisma.conversation.count({ where }),
    ]);

    const now = new Date();
    const conversationsWithWindow = conversations.map((conv: any) => {
      const lastCustomerMsg = conv.lastCustomerMessageAt;
      const is24HourWindowOpen = lastCustomerMsg
        ? now.getTime() - new Date(lastCustomerMsg).getTime() < 24 * 60 * 60 * 1000
        : false;
      return { ...conv, is24HourWindowOpen, canSendFreeMessage: is24HourWindowOpen };
    });

    res.json({
      status: 'success',
      data: {
        conversations: conversationsWithWindow,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages: Math.ceil(total / parseInt(limit)),
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

// Mark all customer messages in a conversation as read without changing conversation status
export const markConversationRead = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;

    const existing = await prisma.conversation.findUnique({
      where: { id },
      select: { messages: true, status: true },
    });

    if (!existing) {
      return res.status(404).json({ status: 'error', message: t('errors.conversation_not_found') });
    }

    const updatedMessages =
      existing.messages && Array.isArray(existing.messages)
        ? existing.messages.map((m: any) => ({
            ...m,
            read: m.from === 'customer' ? true : m.read,
          }))
        : undefined;

    const conversation = await prisma.conversation.update({
      where: { id },
      data: {
        messages: updatedMessages,
        status: 'read',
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

    logger.info('Conversation messages marked read', {
      conversationId: id,
      userId: req.userId,
    });

    const ws = getWebSocketService();
    if (ws) {
      ws.broadcastConversationUpdate(id, { status: 'read' });
    }

    res.json({
      status: 'success',
      data: { conversation },
    });
  } catch (error) {
    return next(error);
  }
};

// Generate external order system jump URL for a customer
// The URL pattern is configured in SystemConfig key "external_order_url_pattern"
// e.g. "https://orders.example.com/customers?phone={{phone}}&id={{customerId}}"
export const getExternalOrderUrl = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { customerId } = req.params;
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true, phoneNumber: true, name: true },
    });
    if (!customer) {
      return res.status(404).json({ success: false, error: 'Customer not found' });
    }

    const config = await prisma.systemConfig.findUnique({
      where: { key: 'external_order_url_pattern' },
    });
    const pattern = (config?.value as any)?.url as string | undefined;
    if (!pattern) {
      return res.json({ success: true, data: { url: null, message: 'external_order_url_pattern not configured' } });
    }

    const url = pattern
      .replace(/\{\{phone\}\}/g, encodeURIComponent(customer.phoneNumber))
      .replace(/\{\{customerId\}\}/g, customer.id)
      .replace(/\{\{name\}\}/g, encodeURIComponent(customer.name || ''));

    res.json({ success: true, data: { url, customer } });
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
