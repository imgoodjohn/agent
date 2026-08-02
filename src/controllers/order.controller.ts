import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import prisma from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';
import { serializeDecimals } from '../utils/serialize';
import { WorkflowService } from '../services/workflow.service';
import { FollowUpService } from '../services/followUp.service';

// Validation schemas
const allowedOrderStatuses = [
  'pending',
  'appointment_pending',
  'paid',
  'shipped',
  'delivered',
  'cancelled',
  'no_answer',
  'abandoned',
] as const;

const createOrderSchema = z.object({
  customerId: z.string().uuid(),
  productId: z.string().uuid().optional(),
  orderType: z.enum(['sale', 'appointment', 'delivery']).optional().default('sale'),
  orderStatus: z.enum(allowedOrderStatuses as any).optional(),
  quantity: z.number().int().min(1).default(1),
  shippingAddress: z.string().optional(),
  consultedSku: z.string().optional(),
  summary: z.string().optional(),
  phoneNumber: z.string().optional(),
  notes: z.string().optional(),
});

const workflowService = new WorkflowService();
const followUpService = new FollowUpService();

const listOrdersSchema = z.object({
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('20'),
  customerId: z.string().uuid().optional(),
  status: z.string().optional(),
  orderType: z.string().optional(),
  search: z.string().optional(),
});

// Create a new order
export const createOrder = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const {
      customerId,
      productId,
      orderType,
      orderStatus,
      quantity,
      shippingAddress,
      consultedSku,
      summary,
      phoneNumber,
      notes,
    } = createOrderSchema.parse(req.body);

    // Verify customer exists
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) {
      throw new AppError(404, t('errors.customer_not_found'));
    }

    let totalAmount = 0;
    const orderItems: any[] = [];

    if (productId && orderType !== 'appointment') {
      const product = await prisma.product.findUnique({
        where: { id: productId },
      });
      if (!product) {
        throw new AppError(404, t('errors.product_not_found'));
      }
      if (product.stock < quantity) {
        throw new AppError(400, t('errors.insufficient_stock'));
      }

      const unitPrice = product.price;
      totalAmount = unitPrice.toNumber() * quantity;
      orderItems.push({
        productId,
        quantity,
        price: unitPrice,
        subtotal: totalAmount,
      });
    }

    const orderNumber = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    const order = await prisma.$transaction(async (tx) => {
      if (orderItems.length > 0 && orderStatus !== 'cancelled') {
        await tx.product.update({
          where: { id: orderItems[0].productId },
          data: { stock: { decrement: orderItems[0].quantity } },
        });
      }

      return tx.order.create({
        data: {
          orderNumber,
          customerId,
          orderType,
          totalAmount,
          status: orderStatus || 'pending',
          shippingAddress,
          consultedSku,
          summary,
          phoneNumber: phoneNumber || customer.phoneNumber,
          notes,
          items: orderItems.length > 0 ? { create: orderItems } : undefined,
        },
        include: {
          customer: {
            select: { id: true, phoneNumber: true, name: true },
          },
          items: {
            include: { product: true },
          },
        },
      });
    });

    logger.info('Order created', {
      orderId: order.id,
      customerId,
      productId,
      orderType,
      userId: req.userId,
    });

    await workflowService.trigger('order_created', {
      customerId,
      orderId: order.id,
      status: order.status,
    });

    const responseOrder = {
      ...order,
      product: order.items[0]?.product || null,
    };

    res.status(201).json({
      status: 'success',
      data: { order: serializeDecimals(responseOrder) },
    });
  } catch (error) {
    return next(error);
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
          select: { id: true, phoneNumber: true, name: true },
        },
        items: {
          include: { product: true },
        },
      },
    });

    if (!order) {
      throw new AppError(404, t('errors.order_not_found'));
    }

    const responseOrder = {
      ...order,
      product: order.items[0]?.product || null,
    };

    res.json({
      status: 'success',
      data: { order: serializeDecimals(responseOrder) },
    });
  } catch (error) {
    return next(error);
  }
};

// Get order history by customer
export const getOrderHistoryByCustomer = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { customerId } = req.params;

    const orders = await prisma.order.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      include: {
        customer: {
          select: { phoneNumber: true, name: true },
        },
        items: {
          include: { product: { select: { name: true, sku: true, price: true } } },
        },
      },
    });

    const responseOrders = orders.map((order) => ({
      ...order,
      product: order.items[0]?.product || null,
    }));

    res.json({
      status: 'success',
      data: { orders: serializeDecimals(responseOrders) },
    });
  } catch (error) {
    return next(error);
  }
};

// List orders with pagination
export const listOrders = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { page, limit, customerId, status, orderType, search } =
      listOrdersSchema.parse(req.query);

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const where: any = {};
    if (customerId) where.customerId = customerId;
    if (status) where.status = status;
    if (orderType) where.orderType = orderType;
    if (search) {
      where.OR = [
        { orderNumber: { contains: search, mode: 'insensitive' } },
        { customer: { phoneNumber: { contains: search, mode: 'insensitive' } } },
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
            select: { phoneNumber: true, name: true },
          },
          items: {
            include: {
              product: {
                select: { name: true, price: true, sku: true },
              },
            },
          },
        },
      }),
      prisma.order.count({ where }),
    ]);

    const responseOrders = orders.map((order) => ({
      ...order,
      product: order.items[0]?.product || null,
    }));

    res.json({
      status: 'success',
      data: {
        orders: serializeDecimals(responseOrders),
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
      throw new AppError(400, t('validation.required_field'));
    }

    if (!allowedOrderStatuses.includes(status as any)) {
      throw new AppError(400, `Invalid order status: ${status}`);
    }

    const existing = await prisma.order.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!existing) {
      throw new AppError(404, t('errors.order_not_found'));
    }

    const wasCancelled = existing.status === 'cancelled';
    const isCancelled = status === 'cancelled';
    // Appointment/reservation orders do not consume physical inventory
    const adjustStock = existing.orderType !== 'appointment' && wasCancelled !== isCancelled;

    const order = await prisma.$transaction(async (tx) => {
      if (adjustStock && existing.items) {
        for (const item of existing.items) {
          if (!item.productId || !item.quantity) continue;
          if (isCancelled) {
            await tx.product.update({
              where: { id: item.productId },
              data: { stock: { increment: item.quantity } },
            });
          } else {
            const product = await tx.product.findUnique({
              where: { id: item.productId },
              select: { stock: true },
            });
            if (!product || product.stock < item.quantity) {
              throw new AppError(400, t('errors.insufficient_stock'));
            }
            await tx.product.update({
              where: { id: item.productId },
              data: { stock: { decrement: item.quantity } },
            });
          }
        }
      }

      return tx.order.update({
        where: { id },
        data: { status },
        include: {
          customer: {
            select: { phoneNumber: true, name: true },
          },
          items: {
            include: {
              product: {
                select: { name: true, price: true, sku: true },
              },
            },
          },
        },
      });
    });

    logger.info('Order status updated', {
      orderId: id,
      status,
      userId: req.userId,
    });

    await workflowService.trigger('order_status_changed', {
      customerId: order.customerId,
      orderId: order.id,
      status,
    });

    followUpService.handleOrderStatusChanged(order.customerId, order.id, status).catch(() => {});

    const responseOrder = {
      ...order,
      product: order.items[0]?.product || null,
    };

    res.json({
      status: 'success',
      data: { order: serializeDecimals(responseOrder) },
    });
  } catch (error) {
    return next(error);
  }
};

// 外部订单系统状态变更回调（无需 JWT，用 secret 鉴权）
export const handleExternalCallback = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { ext_order_id, cs_order_id, cs_customer_id, phone_number, status, secret } = req.body;

    if (!ext_order_id || !status) {
      return res.status(400).json({ status: 'error', message: 'ext_order_id and status are required' });
    }

    if (!allowedOrderStatuses.includes(status as any)) {
      return res.status(400).json({ status: 'error', message: `Invalid order status: ${status}` });
    }

    // 验证回调密钥
    const cfg = await prisma.integrationConfig.findFirst({
      select: { externalOrderCallbackSecret: true },
    });
    if (!cfg?.externalOrderCallbackSecret || !secret) {
      return res.status(403).json({ status: 'error', message: 'Invalid or missing secret' });
    }
    // Use constant-time comparison to prevent timing attacks
    const expected = Buffer.from(cfg.externalOrderCallbackSecret);
    const provided = Buffer.from(secret as string);
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
      return res.status(403).json({ status: 'error', message: 'Invalid or missing secret' });
    }

    // 查找客户
    let customer: any = null;
    if (cs_customer_id) {
      customer = await prisma.customer.findUnique({ where: { id: cs_customer_id }, select: { id: true } });
    }
    if (!customer && phone_number) {
      customer = await prisma.customer.findFirst({ where: { phoneNumber: phone_number }, select: { id: true } });
    }
    if (!customer) {
      return res.status(404).json({ status: 'error', message: 'Customer not found' });
    }

    // 尝试同步内部订单状态（外部订单号与内部 orderNumber 一致，或提供 cs_order_id）
    let orderId = ext_order_id;
    const internalOrder = cs_order_id
      ? await prisma.order.findUnique({ where: { id: cs_order_id }, select: { id: true, orderNumber: true } })
      : await prisma.order.findUnique({ where: { orderNumber: ext_order_id }, select: { id: true, orderNumber: true } });

    if (internalOrder) {
      await prisma.order.update({
        where: { id: internalOrder.id },
        data: { status },
      });
      orderId = internalOrder.id;
      logger.info('Internal order status synced from external callback', { orderId: internalOrder.id, status });
    }

    logger.info('External order callback received', { extOrderId: ext_order_id, status, customerId: customer.id });

    // 触发工作流（跟单发送、标签更新等由工作流引擎处理）
    await workflowService.trigger('order_status_changed', {
      customerId: customer.id,
      orderId,
      status,
    });

    followUpService.handleOrderStatusChanged(customer.id, orderId, status).catch(() => {});

    return res.json({ status: 'success', orderId });
  } catch (error) {
    return next(error);
  }
};
