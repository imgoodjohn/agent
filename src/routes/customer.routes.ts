import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import prisma from '../config/database';
import { asyncHandler } from '../middleware/errorHandler';
import { serializeDecimals } from '../utils/serialize';
import { logger } from '../utils/logger';
import { tagService } from '../services/tag.service';
import { WorkflowService } from '../services/workflow.service';

const router = Router();
const workflowService = new WorkflowService();


// 所有路由需要认证
router.use(authenticate);

// 获取客户列表（支持按标签、意向筛选）
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { search, tags, intent } = req.query;

    const where: any = {};
    if (search) {
      where.OR = [
        { phoneNumber: { contains: search as string, mode: 'insensitive' } },
        { name: { contains: search as string, mode: 'insensitive' } },
        { email: { contains: search as string, mode: 'insensitive' } },
      ];
    }

    if (tags && typeof tags === 'string') {
      const tagList = tags.split(',').map((t) => t.trim());
      where.tags = { hasEvery: tagList };
    }

    if (intent && typeof intent === 'string') {
      const intentTag = intent.startsWith('intent:') ? intent : `intent:${intent}`;
      where.tags = { has: intentTag };
    }

    const customers = await prisma.customer.findMany({
      where,
      include: {
        _count: {
          select: {
            conversations: true,
            orders: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return res.json({
      status: 'success',
      data: {
        customers: customers.map((c) => ({
          ...c,
          conversationCount: c._count.conversations,
          orderCount: c._count.orders,
        })),
      },
    });
  })
);

// 按标签搜索客户
router.post(
  '/search-by-tags',
  asyncHandler(async (req, res) => {
    const { tags } = req.body;

    if (!Array.isArray(tags) || tags.length === 0) {
      return res.status(400).json({ status: 'error', message: 'tags array is required' });
    }

    const customers = await prisma.customer.findMany({
      where: { tags: { hasEvery: tags } },
      orderBy: { updatedAt: 'desc' },
    });

    return res.json({ status: 'success', data: { customers } });
  })
);

// 获取单个客户（含聚合统计）
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;

    const [customer, totalSpentAgg, lastConv] = await Promise.all([
      prisma.customer.findUnique({
        where: { id },
        include: {
          conversations: { take: 10 },
          orders: {
            orderBy: { createdAt: 'desc' },
            take: 10,
            include: {
              items: { include: { product: { select: { name: true } } } },
            },
          },
          memories: { orderBy: { createdAt: 'desc' }, take: 20 },
        },
      }),
      prisma.order.aggregate({
        where: { customerId: id, status: { notIn: ['cancelled'] } },
        _sum: { totalAmount: true },
      }),
      prisma.conversation.findFirst({
        where: { customerId: id },
        orderBy: { lastMessageAt: 'desc' },
        select: { lastMessageAt: true },
      }),
    ]);

    if (!customer) {
      return res.status(404).json({ status: 'error', message: 'Customer not found' });
    }

    const INTENT_TAGS = ['hot_lead', 'payment', 'general_inquiry', 'lost_customer'];
    const intentTag = customer.tags.find((t) => INTENT_TAGS.some((it) => t === it || t === `intent:${it}`)) || null;

    return res.json({
      status: 'success',
      data: {
        customer: serializeDecimals({
          ...customer,
          totalSpent: totalSpentAgg._sum.totalAmount || 0,
          lastContactAt: lastConv?.lastMessageAt || null,
          intentTag,
        }),
      },
    });
  })
);

// 创建客户
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { phoneNumber, name, email, tags, notes } = req.body;

    if (!phoneNumber) {
      return res.status(400).json({ status: 'error', message: 'Phone number is required' });
    }

    const existing = await prisma.customer.findUnique({ where: { phoneNumber } });
    if (existing) {
      return res.status(409).json({ status: 'error', message: 'Customer with this phone number already exists' });
    }

    const tagIds = tags && tags.length ? await tagService.ensureTags(tags) : [];
    const customer = await prisma.customer.create({
      data: {
        phoneNumber,
        name,
        email,
        notes,
        tags: tagIds,
      },
    });

    workflowService.trigger('customer_created', { customerId: customer.id }).catch((error: any) => {
      logger.error('Workflow trigger failed', { error: error.message, customerId: customer.id });
    });

    return res.status(201).json({ status: 'success', data: { customer } });
  })
);

// 更新客户标签（手动增删改）
router.patch(
  '/:id/tags',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { add, remove } = req.body;

    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) {
      return res.status(404).json({ status: 'error', message: 'Customer not found' });
    }

    let tags = new Set(customer.tags);
    if (Array.isArray(add) && add.length > 0) {
      const addIds = await tagService.ensureTags(add);
      addIds.forEach((tag: string) => tags.add(tag));
    }
    if (Array.isArray(remove)) {
      for (const tag of remove) {
        const resolvedId = await tagService.resolveTagId(tag);
        tags.delete(resolvedId || tag);
      }
    }

    const updated = await prisma.customer.update({
      where: { id },
      data: { tags: { set: Array.from(tags) } },
    });

    return res.json({ status: 'success', data: { customer: updated } });
  })
);

// 更新客户
router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { name, email, phoneNumber, notes, tags } = req.body;

    const existingCustomer = await prisma.customer.findUnique({ where: { id } });
    if (!existingCustomer) {
      return res.status(404).json({ status: 'error', message: 'Customer not found' });
    }

    if (phoneNumber) {
      const existing = await prisma.customer.findFirst({
        where: { phoneNumber, id: { not: id } },
      });
      if (existing) {
        return res.status(409).json({ status: 'error', message: 'Customer with this phone number already exists' });
      }
    }

    const data: any = { name, email, phoneNumber, notes };
    if (tags !== undefined) {
      data.tags = tags && tags.length ? await tagService.ensureTags(tags) : [];
    }

    const customer = await prisma.customer.update({
      where: { id },
      data,
    });

    return res.json({ status: 'success', data: { customer } });
  })
);

// 更新客户备注
router.patch(
  '/:id/notes',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { notes } = req.body;

    const existingCustomer = await prisma.customer.findUnique({ where: { id } });
    if (!existingCustomer) {
      return res.status(404).json({ status: 'error', message: 'Customer not found' });
    }

    const customer = await prisma.customer.update({
      where: { id },
      data: { notes },
    });

    return res.json({ status: 'success', data: { customer } });
  })
);

// 获取客户记忆
router.get(
  '/:id/memories',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { search } = req.query;

    const where: any = { customerId: id };
    if (search) {
      where.content = { contains: search as string, mode: 'insensitive' };
    }

    const memories = await prisma.customerMemory.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    return res.json({ status: 'success', data: { memories } });
  })
);

// 创建客户记忆
router.post(
  '/:id/memories',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { content, source = 'manual', tags = [] } = req.body;

    if (!content) {
      return res.status(400).json({ status: 'error', message: 'Content is required' });
    }

    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) {
      return res.status(404).json({ status: 'error', message: 'Customer not found' });
    }

    const memory = await prisma.customerMemory.create({
      data: {
        customerId: id,
        content,
        source,
        tags,
      },
    });

    return res.status(201).json({ status: 'success', data: { memory } });
  })
);

// 更新客户记忆
router.put(
  '/:id/memories/:memoryId',
  asyncHandler(async (req, res) => {
    const { id, memoryId } = req.params;
    const { content, source, tags } = req.body;

    const memory = await prisma.customerMemory.findUnique({ where: { id: memoryId } });
    if (!memory || memory.customerId !== id) {
      return res.status(404).json({ status: 'error', message: 'Memory not found' });
    }

    const updated = await prisma.customerMemory.update({
      where: { id: memoryId },
      data: {
        content,
        source,
        tags: tags ?? undefined,
      },
    });

    return res.json({ status: 'success', data: { memory: updated } });
  })
);

// 删除客户记忆
router.delete(
  '/:id/memories/:memoryId',
  asyncHandler(async (req, res) => {
    const { id, memoryId } = req.params;

    const memory = await prisma.customerMemory.findUnique({ where: { id: memoryId } });
    if (!memory || memory.customerId !== id) {
      return res.status(404).json({ status: 'error', message: 'Memory not found' });
    }

    await prisma.customerMemory.delete({
      where: { id: memoryId },
    });

    return res.json({ status: 'success', message: 'Memory deleted successfully' });
  })
);

// 删除客户
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;

    const existingCustomer = await prisma.customer.findUnique({
      where: { id },
      include: { orders: true, conversations: true },
    });
    if (!existingCustomer) {
      return res.status(404).json({ status: 'error', message: 'Customer not found' });
    }
    if (existingCustomer.orders.length > 0 || existingCustomer.conversations.length > 0) {
      return res.status(409).json({ status: 'error', message: 'Customer has orders or conversations and cannot be deleted' });
    }

    await prisma.customer.delete({
      where: { id },
    });

    return res.json({ status: 'success', message: 'Customer deleted successfully' });
  })
);

// 聚合客户在系统内的所有相关数据
router.get(
  '/:id/system-data',
  asyncHandler(async (req, res) => {
    const { id } = req.params;

    const customer = await prisma.customer.findUnique({ where: { id } });
    if (!customer) {
      return res.status(404).json({ status: 'error', message: 'Customer not found' });
    }

    const [conversations, orders, memories, scheduledMessages, followUpLogs, workflowRules] = await Promise.all([
      prisma.conversation.findMany({
        where: { customerId: id },
        take: 20,
      }),
      prisma.order.findMany({
        where: { customerId: id },
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: { items: { include: { product: { select: { name: true } } } } },
      }),
      prisma.customerMemory.findMany({
        where: { customerId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.scheduledMessage.findMany({
        where: { customerId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      prisma.followUpLog.findMany({
        where: { customerId: id },
        orderBy: { sentAt: 'desc' },
        take: 50,
      }),
      prisma.workflowRule.findMany({
        where: { isActive: true },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    return res.json({
      status: 'success',
      data: serializeDecimals({
        customer,
        conversations,
        orders,
        memories,
        scheduledMessages,
        followUpLogs,
        workflowRules,
      }),
    });
  })
);

export default router;
