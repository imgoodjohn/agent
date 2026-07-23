import { Prisma } from '@prisma/client';
import prisma from '../../config/database';
import { logger } from '../../utils/logger';

interface ToolResult {
  success: boolean;
  data?: any;
  error?: string;
}

export class ToolExecutor {
  // 搜索商品（支持多关键词，类似RAG效果）
  async searchProducts(params: {
    query: string;
    category?: string;
    limit?: number;
    contextTags?: string[]; // 上下文中的产品类型标签
  }): Promise<ToolResult> {
    try {
      const { query, category, limit = 10, contextTags = [] } = params;

      logger.debug('Searching products', { query, category, limit, contextTags });

      // 分词：支持多关键词（空格或逗号分隔）
      const keywords = query
        .split(/[\s,，]+/)
        .filter(k => k.length > 0)
        .map(k => k.trim().toLowerCase());

      // 构建多关键词搜索条件（类似向量搜索的多维度匹配）
      const searchConditions: Prisma.ProductWhereInput[] = keywords.map(keyword => ({
        OR: [
          { name: { contains: keyword, mode: Prisma.QueryMode.insensitive } },
          { description: { contains: keyword, mode: Prisma.QueryMode.insensitive } },
          { sku: { contains: keyword, mode: Prisma.QueryMode.insensitive } },
        ],
      }));

      // 如果有上下文标签，优先匹配这些类别
      const categoryConditions: Prisma.ProductWhereInput[] = [];
      if (category) {
        categoryConditions.push({ category });
      }
      if (contextTags.length > 0) {
        categoryConditions.push({ category: { in: contextTags } });
      }

      const where: Prisma.ProductWhereInput =
        categoryConditions.length > 0
          ? { AND: [...searchConditions, { OR: categoryConditions }] }
          : { AND: searchConditions };

      const products = await prisma.product.findMany({
        where,
        take: limit,
        select: {
          id: true,
          sku: true,
          name: true,
          description: true,
          price: true,
          stock: true,
          category: true,
          details: true,
        },
        orderBy: contextTags.length > 0
          ? { category: 'asc' }
          : { createdAt: 'desc' },
      });

      // 计算相关度得分（简单实现，模拟向量相似度）
      const scoredProducts = products.map(product => {
        let score = 0;
        const productText = `${product.name} ${product.description} ${product.sku}`.toLowerCase();

        // 关键词匹配得分
        keywords.forEach(keyword => {
          if (productText.includes(keyword)) {
            score += 10;
          }
        });

        // 类别匹配加分
        if (contextTags.includes(product.category || '')) {
          score += 20;
        }
        if (category === product.category) {
          score += 15;
        }

        return { ...product, relevanceScore: score };
      });

      // 按相关度排序
      scoredProducts.sort((a, b) => b.relevanceScore - a.relevanceScore);

      return {
        success: true,
        data: scoredProducts,
      };
    } catch (error: any) {
      logger.error('Product search failed', { error: error.message, params });
      return {
        success: false,
        error: error.message,
      };
    }
  }

  // 查询订单状态
  async checkOrderStatus(params: {
    orderId?: string;
    phoneNumber?: string;
  }): Promise<ToolResult> {
    try {
      const { orderId, phoneNumber } = params;

      if (!orderId && !phoneNumber) {
        return {
          success: false,
          error: 'orderId or phoneNumber is required',
        };
      }

      logger.debug('Checking order status', { orderId, phoneNumber });

      const orders = await prisma.order.findMany({
        where: orderId
          ? { id: orderId }
          : {
              customer: {
                phoneNumber,
              },
            },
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
                  sku: true,
                },
              },
            },
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
        take: orderId ? 1 : 5,
      });

      return {
        success: true,
        data: orders,
      };
    } catch (error: any) {
      logger.error('Order status check failed', { error: error.message, params });
      return {
        success: false,
        error: error.message,
      };
    }
  }

  // 搜索知识库
  async searchKnowledgeBase(params: {
    query: string;
    category?: string;
    limit?: number;
  }): Promise<ToolResult> {
    try {
      const { query, category, limit = 5 } = params;

      logger.debug('Searching knowledge base', { query, category, limit });

        const articleWhere: Prisma.KnowledgeArticleWhereInput = {
        isPublished: true,
        OR: [
          { title: { contains: query, mode: Prisma.QueryMode.insensitive } },
          { content: { contains: query, mode: Prisma.QueryMode.insensitive } },
          { keywords: { has: query } },
        ],
      };
      if (category) {
        articleWhere.category = category;
      }

      const articles = await prisma.knowledgeArticle.findMany({
        where: articleWhere,
        take: limit,
        select: {
          id: true,
          title: true,
          content: true,
          category: true,
          keywords: true,
        },
      });

      return {
        success: true,
        data: articles,
      };
    } catch (error: any) {
      logger.error('Knowledge base search failed', { error: error.message, params });
      return {
        success: false,
        error: error.message,
      };
    }
  }

  // 创建订单
  async createOrder(params: {
    customerId: string;
    items: Array<{ productId: string; quantity: number }>;
    shippingAddress?: any;
    notes?: string;
  }): Promise<ToolResult> {
    try {
      const { customerId, items, shippingAddress, notes } = params;

      logger.debug('Creating order', { customerId, itemCount: items.length });

      // 验证商品库存和计算总价
      let totalAmount = 0;
      const orderItems = [];

      for (const item of items) {
        const product = await prisma.product.findUnique({
          where: { id: item.productId },
        });

        if (!product) {
          return {
            success: false,
            error: `Product ${item.productId} not found`,
          };
        }

        if (product.stock < item.quantity) {
          return {
            success: false,
            error: `Insufficient stock for ${product.name}`,
          };
        }

        const itemTotal = product.price.toNumber() * item.quantity;
        totalAmount += itemTotal;

        orderItems.push({
          productId: item.productId,
          quantity: item.quantity,
          price: product.price,
          subtotal: itemTotal,
        });
      }

      // 创建订单
      const orderNumber = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const order = await prisma.order.create({
        data: {
          orderNumber,
          customerId,
          totalAmount,
          status: 'pending',
          shippingAddress,
          notes,
          items: {
            create: orderItems,
          },
        },
        include: {
          items: {
            include: {
              product: true,
            },
          },
        },
      });

      // 更新库存
      for (const item of items) {
        await prisma.product.update({
          where: { id: item.productId },
          data: {
            stock: {
              decrement: item.quantity,
            },
          },
        });
      }

      return {
        success: true,
        data: order,
      };
    } catch (error: any) {
      logger.error('Order creation failed', { error: error.message, params });
      return {
        success: false,
        error: error.message,
      };
    }
  }

  // 添加客户标签
  async addCustomerTag(params: {
    customerId: string;
    tag: string;
  }): Promise<ToolResult> {
    try {
      const { customerId, tag } = params;

      logger.debug('Adding customer tag', { customerId, tag });

      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
      });

      if (!customer) {
        return {
          success: false,
          error: 'Customer not found',
        };
      }

      const currentTags = customer.tags || [];
      if (currentTags.includes(tag)) {
        return {
          success: true,
          data: { message: 'Tag already exists' },
        };
      }

      const updatedCustomer = await prisma.customer.update({
        where: { id: customerId },
        data: {
          tags: {
            push: tag,
          },
        },
      });

      return {
        success: true,
        data: updatedCustomer,
      };
    } catch (error: any) {
      logger.error('Add customer tag failed', { error: error.message, params });
      return {
        success: false,
        error: error.message,
      };
    }
  }

  // 执行工具调用
  async execute(toolName: string, params: any): Promise<ToolResult> {
    logger.info('Executing tool', { toolName, params });

    switch (toolName) {
      case 'search_products':
        return this.searchProducts(params);
      case 'check_order_status':
        return this.checkOrderStatus(params);
      case 'search_knowledge_base':
        return this.searchKnowledgeBase(params);
      case 'create_order':
        return this.createOrder(params);
      case 'add_customer_tag':
        return this.addCustomerTag(params);
      default:
        return {
          success: false,
          error: `Unknown tool: ${toolName}`,
        };
    }
  }
}
