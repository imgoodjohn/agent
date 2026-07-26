import { Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';
import { serializeDecimals } from '../utils/serialize';
import { cache } from '../services/cache.service';

// Validation schemas
const createProductSchema = z.object({
  sku: z.string().max(50).optional(),
  name: z.string().max(100),
  description: z.string().optional(),
  details: z.any().optional(),
  price: z.number().positive().optional(),
  stock: z.number().int().min(0).optional(),
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
  imageUrl: z.string().optional(),
});

const updateProductSchema = z.object({
  sku: z.string().max(50).optional(),
  name: z.string().max(100).optional(),
  description: z.string().optional(),
  details: z.any().optional(),
  price: z.number().positive().optional(),
  stock: z.number().int().min(0).optional(),
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
  imageUrl: z.string().optional(),
});

const searchProductsSchema = z.object({
  search: z.string().optional(),
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('20'),
});

// Search for products
export const searchProducts = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { search, page, limit } = searchProductsSchema.parse(req.query);

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const where = search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' as const } },
            { description: { contains: search, mode: 'insensitive' as const } },
            { tags: { hasSome: [search] } },
          ],
        }
      : {};

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.product.count({ where }),
    ]);

    res.json({
      status: 'success',
      data: {
        products: serializeDecimals(products),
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

// List all products
export const listProducts = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { search } = req.query;

    const where: any = {};
    if (search) {
      where.OR = [
        { name: { contains: search as string, mode: 'insensitive' } },
        { description: { contains: search as string, mode: 'insensitive' } },
        { sku: { contains: search as string, mode: 'insensitive' } },
        { tags: { hasSome: [search as string] } },
      ];
    }

    const products = await prisma.product.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      status: 'success',
      products: serializeDecimals(products),
    });
  } catch (error) {
    return next(error);
  }
};

// Create a new product
export const createProduct = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = createProductSchema.parse(req.body);

    // Backwards-compatible normalization: accept price/stock/category inside details
    const details = (data.details || {}) as Record<string, any>;
    const price = data.price ?? details.price ?? 0;
    const stock = data.stock ?? details.stock ?? 100;
    const category = data.category ?? details.category;

    if (data.sku) {
      const existingSku = await prisma.product.findUnique({ where: { sku: data.sku } });
      if (existingSku) {
        throw new AppError(409, t('errors.product_sku_exists'));
      }
    }

    const product = await prisma.product.create({
      data: {
        sku: data.sku,
        name: data.name,
        description: data.description,
        details: data.details,
        price,
        stock,
        category,
        tags: data.tags || [],
        imageUrl: data.imageUrl,
      },
    });

    logger.info('Product created', {
      productId: product.id,
      name: data.name,
      userId: req.userId,
    });

    invalidateProductTagsCache();

    res.status(201).json({
      status: 'success',
      data: { product: serializeDecimals(product) },
    });
  } catch (error) {
    return next(error);
  }
};

// Get product by ID
export const getProductById = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;

    const product = await prisma.product.findUnique({
      where: { id },
    });

    if (!product) {
      throw new AppError(404, t('errors.product_not_found'));
    }

    res.json({
      status: 'success',
      data: { product: serializeDecimals(product) },
    });
  } catch (error) {
    return next(error);
  }
};

// Update product
export const updateProduct = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const data = updateProductSchema.parse(req.body);

    if (data.sku) {
      const existingSku = await prisma.product.findFirst({
        where: { sku: data.sku, id: { not: id } },
      });
      if (existingSku) {
        throw new AppError(409, t('errors.product_sku_exists'));
      }
    }

    const product = await prisma.product.update({
      where: { id },
      data,
    });

    logger.info('Product updated', {
      productId: id,
      userId: req.userId,
    });

    invalidateProductTagsCache();

    res.json({
      status: 'success',
      data: { product: serializeDecimals(product) },
    });
  } catch (error) {
    return next(error);
  }
};

// List all unique product tags
const PRODUCT_TAGS_CACHE_KEY = 'product:tags';

export const getProductTags = async (
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const cached = cache.get<string[]>(PRODUCT_TAGS_CACHE_KEY);
    if (cached) {
      return res.json({
        status: 'success',
        data: cached,
      });
    }

    const rows = (await prisma.$queryRawUnsafe<{ tag: string }[]>(
      `SELECT DISTINCT unnest(tags) as tag FROM products WHERE array_length(tags, 1) > 0`
    )) || [];

    const tags = rows.map((r) => r.tag).sort();
    cache.set(PRODUCT_TAGS_CACHE_KEY, tags, 300);

    res.json({
      status: 'success',
      data: tags,
    });
  } catch (error) {
    return next(error);
  }
};

export const invalidateProductTagsCache = () => {
  cache.del(PRODUCT_TAGS_CACHE_KEY);
};

// Delete product
export const deleteProduct = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;

    const relatedItems = await prisma.orderItem.count({ where: { productId: id } });
    if (relatedItems > 0) {
      throw new AppError(400, t('errors.product_has_orders'));
    }

    await prisma.product.delete({
      where: { id },
    });

    logger.info('Product deleted', {
      productId: id,
      userId: req.userId,
    });

    invalidateProductTagsCache();

    res.json({
      status: 'success',
      message: t('products.deleted'),
    });
  } catch (error) {
    return next(error);
  }
};
