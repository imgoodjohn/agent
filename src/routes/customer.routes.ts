import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import prisma from '../config/database';
import { asyncHandler } from '../middleware/errorHandler';

const router = Router();

// 所有路由需要认证
router.use(authenticate);

// 获取客户列表
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { search } = req.query;

    const where: any = {};
    if (search) {
      where.OR = [
        { phoneNumber: { contains: search as string } },
        { name: { contains: search as string } },
        { email: { contains: search as string } },
      ];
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
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      customers: customers.map((c) => ({
        ...c,
        conversationCount: c._count.conversations,
        orderCount: c._count.orders,
      })),
    });
  })
);

// 获取单个客户
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;

    const customer = await prisma.customer.findUnique({
      where: { id },
      include: {
        conversations: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
        orders: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });

    if (!customer) {
      return res.status(404).json({ message: 'Customer not found' });
    }

    return res.json(customer);
  })
);

// 创建客户
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { phoneNumber, name, email, tags } = req.body;

    if (!phoneNumber) {
      return res.status(400).json({ message: 'Phone number is required' });
    }

    const customer = await prisma.customer.create({
      data: {
        phoneNumber,
        name,
        email,
        tags: tags || [],
      },
    });

    return res.status(201).json(customer);
  })
);

// 更新客户
router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { name, email, tags } = req.body;

    const customer = await prisma.customer.update({
      where: { id },
      data: {
        name,
        email,
        tags: tags || [],
      },
    });

    res.json(customer);
  })
);

// 删除客户
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;

    await prisma.customer.delete({
      where: { id },
    });

    res.json({ message: 'Customer deleted successfully' });
  })
);

export default router;
