import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';

// Validation schemas
const createOrderSchema = z.object({
  customerId: z.string().uuid(),
  productId: z.string().uuid(),
  orderStatus: z.string().max(50),
});

const listOrdersSchema = z.object({
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('20'),
  customerId: z.string().uuid().optional(),
  status: z.string().optional(),
  search: z.string().optional(),
});

// Create a new order
export const createOrder = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { customerId, productId, orderStatus } = createOrderSchema.parse(req.body);

    // Verify customer exists
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) {
      throw new AppError(404, t('errors.customer_not_found'));
    }

    // Verify product exists
    const product = await prisma.product.findUnique({
      where: { id: productId },
    });
    if (!product) {
      throw new AppError(404, t('errors.product_not_found'));
    }

    // Create order
    const order = await prisma.order.create({
      data: {
        customerId,
        productId,
        orderStatus,
      },
      include: {
        customer: {
          select: {
            id: true,
            phoneNumber: true,
          },
        },
        product: {
          select: {
            id: true,
            sku: true,
            name: true,
          },
        },
      },
    });

    logger.info('Order created', {
      orderId: order.id,
      customerId,
      productId,
      userId: req.userId,
    });

    res.status(201).json({
      status: 'success',
      data: { order },
    });
  } catch (error) {
    next(error);
  }
};

// Get order by ID
export const getOrderById = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        customer: {
          select: {
            id: true,
            phoneNumber: true,
          },
        },
        product: {
          select: {
            id: true,
            sku: true,
            name: true,
          },
        },
      },
    });

    if (!order) {
      throw new AppError(404, t('errors.order_not_found'));
    }

    res.json({
      status: 'success',
      data: { order },
    });
  } catch (error) {
    next(error);
  }
};

// List orders with pagination
export const listOrders = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { page, limit, customerId, status, search } = listOrdersSchema.parse(req.query);

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const where: any = {};
    if (customerId) {
      where.customerId = customerId;
    }
    if (status) {
      where.status = status;
    }
    if (search) {
      where.OR = [
        { orderNumber: { contains: search } },
        { customer: { phoneNumber: { contains: search } } },
      ];
    }

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { createdAt: 'desc' },
        include: {
          customer: {
            select: {
              phoneNumber: true,
              name: true,
            },
          },
          items: {
            include: {
              product: {
                select: {
                  name: true,
                  price: true,
                },
              },
            },
          },
        },
      }),
      prisma.order.count({ where }),
    ]);

    res.json({
      status: 'success',
      orders,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    next(error);
  }
};

// Update order status
export const updateOrderStatus = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status) {
      throw new AppError(400, 'Status is required');
    }

    const order = await prisma.order.update({
      where: { id },
      data: { status },
      include: {
        customer: {
          select: {
            phoneNumber: true,
            name: true,
          },
        },
        items: {
          include: {
            product: {
              select: {
                name: true,
                price: true,
              },
            },
          },
        },
      },
    });

    logger.info('Order status updated', {
      orderId: id,
      status,
      userId: req.userId,
    });

    res.json({
      status: 'success',
      data: { order },
    });
  } catch (error) {
    next(error);
  }
};
