import { Prisma } from '@prisma/client';
import axios from 'axios';
import prisma from '../../config/database';
import { logger } from '../../utils/logger';
import { tagService } from '../tag.service';
import { WorkflowService } from '../workflow.service';
import { WhatsAppSenderService } from '../whatsappSender.service';
import { KnowledgeBaseService } from '../knowledgeBase.service';

const workflowService = new WorkflowService();

// ── 外部订单系统集成 ──────────────────────────────────────────────
interface ExternalOrderConfig {
  baseUrl: string;
  authType: string;
  authValue: string;
}

async function getExternalOrderConfig(): Promise<ExternalOrderConfig | null> {
  const cfg = await prisma.integrationConfig.findFirst({
    select: { externalOrderBaseUrl: true, externalOrderAuthType: true, externalOrderAuthValue: true },
  });
  if (!cfg?.externalOrderBaseUrl || !cfg?.externalOrderAuthValue) return null;
  return {
    baseUrl: cfg.externalOrderBaseUrl.replace(/\/$/, ''),
    authType: cfg.externalOrderAuthType || 'bearer',
    authValue: cfg.externalOrderAuthValue,
  };
}

function buildExtAuthHeaders(cfg: ExternalOrderConfig): Record<string, string> {
  const base: Record<string, string> = { 'Content-Type': 'application/json' };
  switch (cfg.authType) {
    case 'api_key':  return { ...base, 'X-Api-Key': cfg.authValue };
    case 'basic':    return { ...base, Authorization: `Basic ${cfg.authValue}` };
    default:         return { ...base, Authorization: `Bearer ${cfg.authValue}` };
  }
}

interface ToolResult {
  success: boolean;
  data?: any;
  error?: string;
}

const INTERNAL_TAG_PREFIXES = ['intent:', '意向：', 'sku:', 'sku：', 'phone:', '电话：', 'time:', '时间：'];

function isInternalTag(tag: string): boolean {
  return INTERNAL_TAG_PREFIXES.some((p) => tag.toLowerCase().startsWith(p.toLowerCase()));
}

export class ToolExecutor {
  // 搜索商品（支持多关键词、标签过滤、批量查询，类似 RAG 召回排序）
  async searchProducts(params: {
    query?: string;
    queries?: string[];
    tags?: string[];
    category?: string;
    limit?: number;
    contextTags?: string[]; // 上下文中的产品类型标签
    customerId?: string;
  }): Promise<ToolResult> {
    try {
      let {
        query,
        queries = [],
        tags = [],
        category,
        limit = 10,
        contextTags = [],
        customerId,
      } = params;

      const allQueries = queries.length > 0 ? queries : [query || ''];
      logger.debug('Searching products', { queries: allQueries, tags, category, limit, contextTags, customerId });

      const productMap = new Map<string, any>();

      for (const q of allQueries) {
        const keywords = q
          .split(/[\s,，]+/)
          .filter(k => k.length > 0)
          .map(k => k.trim().toLowerCase());

        // 构建多关键词搜索条件（名称、描述、SKU、标签）
        const keywordConditions: Prisma.ProductWhereInput[] = keywords.map(keyword => ({
          OR: [
            { name: { contains: keyword, mode: Prisma.QueryMode.insensitive } },
            { description: { contains: keyword, mode: Prisma.QueryMode.insensitive } },
            { sku: { contains: keyword, mode: Prisma.QueryMode.insensitive } },
            { tags: { has: keyword } },
          ],
        }));

        const andConditions: Prisma.ProductWhereInput[] = [];
        if (keywordConditions.length > 0) {
          andConditions.push({ OR: keywordConditions });
        }
        if (tags.length > 0) {
          andConditions.push({ tags: { hasSome: tags } });
        }
        if (category) {
          andConditions.push({ category });
        }
        if (contextTags.length > 0) {
          andConditions.push({ category: { in: contextTags } });
        }

        const where: Prisma.ProductWhereInput =
          andConditions.length > 0 ? { AND: andConditions } : {};

        // 没有关键词的纯分类列表按名称稳定排序，有关键词时优先按更新时间召回再配合相关性排序
        const orderBy = keywordConditions.length > 0 ? { updatedAt: 'desc' as const } : { name: 'asc' as const };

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
            imageUrl: true,
            tags: true,
            details: true,
          },
          orderBy,
        });

        for (const product of products) {
          const score = this.scoreProduct(product, keywords, category, contextTags, tags);
          if (productMap.has(product.id)) {
            const existing = productMap.get(product.id);
            existing.relevanceScore += score;
          } else {
            productMap.set(product.id, { ...product, relevanceScore: score });
          }
        }

        // PostgreSQL 全文检索召回，补充 ILIKE 搜索不到的语义相关商品
        const ftProducts = await this.fullTextSearch(q, limit * 3, tags, category);
        for (const product of ftProducts) {
          const score = this.scoreProduct(product, keywords, category, contextTags, tags);
          if (score === 0) continue;
          if (productMap.has(product.id)) {
            const existing = productMap.get(product.id);
            existing.relevanceScore += score + product.rank * 100;
          } else {
            productMap.set(product.id, { ...product, relevanceScore: score + product.rank * 100 });
          }
        }
      }

      // 如果所有 query 都没有匹配结果，用单关键词降级搜索（拆分后逐词）
      if (productMap.size === 0 && allQueries.length > 0) {
        const fallbackKeywords = allQueries
          .flatMap((q) => q.split(/[\s,，]+/).filter((k) => k.length >= 2))
          .slice(0, 5);
        for (const kw of fallbackKeywords) {
          const fallbackProducts = await prisma.product.findMany({
            where: {
              OR: [
                { name: { contains: kw, mode: Prisma.QueryMode.insensitive } },
                { sku: { contains: kw, mode: Prisma.QueryMode.insensitive } },
                { description: { contains: kw, mode: Prisma.QueryMode.insensitive } },
              ],
            },
            take: limit,
            select: { id: true, sku: true, name: true, description: true, price: true, stock: true, category: true, imageUrl: true, tags: true, details: true },
            orderBy: { updatedAt: 'desc' },
          });
          for (const product of fallbackProducts) {
            if (!productMap.has(product.id)) {
              const score = this.scoreProduct(product, [kw.toLowerCase()], category, contextTags, tags);
              if (score > 0) productMap.set(product.id, { ...product, relevanceScore: score * 0.6 }); // 降级权重打折
            }
          }
        }
      }

      const scoredProducts = Array.from(productMap.values());
      scoredProducts.sort((a, b) => {
        if (b.relevanceScore !== a.relevanceScore) {
          return b.relevanceScore - a.relevanceScore;
        }
        return String(a.name || '').localeCompare(String(b.name || ''));
      });

      // 只向 LLM 返回公开商品字段，内部 tags/details/relevanceScore 不暴露
      const cleanProduct = (p: any) => {
        const { tags, details, relevanceScore, rank, ...rest } = p;
        return rest;
      };

      return {
        success: true,
        data: scoredProducts.slice(0, limit).map(cleanProduct),
      };
    } catch (error: any) {
      logger.error('Product search failed', { error: error.message, params });
      return {
        success: false,
        error: error.message,
      };
    }
  }

  // PostgreSQL 全文检索（tsvector + ts_rank_cd），使用 simple 配置器支持中英文混合
  private async fullTextSearch(
    query: string,
    limit: number,
    filterTags: string[] = [],
    category?: string
  ): Promise<any[]> {
    try {
      const q = query.trim();
      if (!q) return [];

      const tsQuery = Prisma.sql`plainto_tsquery('pg_catalog.simple', ${q})`;

      const results: any[] = await prisma.$queryRaw`
        SELECT
          p.id,
          p.sku,
          p.name,
          p.description,
          p.price::text as price,
          p.stock,
          p.category,
          p.image_url as "imageUrl",
          p.tags,
          p.details,
          ts_rank_cd(to_tsvector('pg_catalog.simple', coalesce(p.name, '') || ' ' || coalesce(p.description, '') || ' ' || coalesce(p.sku, '')), ${tsQuery}) as rank
        FROM "products" p
        WHERE to_tsvector('pg_catalog.simple', coalesce(p.name, '') || ' ' || coalesce(p.description, '') || ' ' || coalesce(p.sku, '')) @@ ${tsQuery}
        ORDER BY rank DESC
        LIMIT ${limit}
      `;

      return results
        .map((p: any) => ({
          ...p,
          price: p.price ? Number(p.price) : 0,
          relevanceScore: 0,
        }))
        .filter((p: any) => this.matchesFilters(p, category, filterTags));
    } catch (error: any) {
      logger.error('Full-text search failed', { error: error.message, query });
      return [];
    }
  }

  private matchesFilters(product: any, category?: string, filterTags: string[] = []): boolean {
    if (category && product.category !== category) return false;
    if (filterTags.length > 0) {
      const tags: string[] = (product.tags || []).map((t: string) => t.toLowerCase());
      if (!filterTags.some(t => tags.includes(t.toLowerCase()))) return false;
    }
    return true;
  }

  private scoreProduct(
    product: any,
    keywords: string[],
    category?: string,
    contextTags: string[] = [],
    filterTags: string[] = []
  ): number {
    let score = 0;
    const name = (product.name || '').toLowerCase();
    const desc = (product.description || '').toLowerCase();
    const sku = (product.sku || '').toLowerCase();
    const details = JSON.stringify(product.details || {}).toLowerCase();
    const tags: string[] = (product.tags || []).map((t: string) => t.toLowerCase());

    keywords.forEach(keyword => {
      if (sku === keyword) score += 150;
      else if (sku.startsWith(keyword) || sku.endsWith(keyword)) score += 80;
      else if (sku.includes(keyword)) score += 40;

      // 名称精确词边界匹配（整词）奖励
      const wordBoundary = new RegExp(`(^|[\\s\\-_/])${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[\\s\\-_/])`, 'i');
      if (wordBoundary.test(name)) score += 50;
      else if (name.includes(keyword)) score += 25;

      if (tags.some(t => t === keyword)) score += 35;
      else if (tags.some(t => t.includes(keyword) || keyword.includes(t))) score += 20;

      if (desc.includes(keyword)) score += 10;
      if (details.includes(keyword)) score += 5;
    });

    filterTags.forEach(tag => {
      if (tags.includes(tag.toLowerCase())) score += 30;
    });

    if (contextTags.includes(product.category || '')) {
      score += 20;
    }
    if (category && category === product.category) {
      score += 15;
    }

    return score;
  }

  // 查询订单状态（必须绑定当前已验证客户）
  async checkOrderStatus(params: {
    customerId: string;
    orderId?: string;
    phoneNumber?: string;
  }): Promise<ToolResult> {
    try {
      const { customerId, orderId, phoneNumber } = params;

      if (!customerId) {
        return {
          success: false,
          error: 'customerId is required',
        };
      }

      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { phoneNumber: true },
      });
      if (!customer) {
        return { success: false, error: 'Customer not found' };
      }

      // 如果模型显式传了手机号，必须和当前已验证客户一致
      if (phoneNumber && phoneNumber !== customer.phoneNumber) {
        return { success: false, error: 'Phone number does not match the current customer' };
      }

      logger.debug('Checking order status', { customerId, orderId, phoneNumber: customer.phoneNumber });

      const where: any = { customerId };
      if (orderId) {
        where.id = orderId;
      }

      const orders = await prisma.order.findMany({
        where,
        include: {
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
        data: orders.map((order: any) => this.sanitizeOrder(order)),
      };
    } catch (error: any) {
      logger.error('Order status check failed', { error: error.message, params });
      return {
        success: false,
        error: error.message,
      };
    }
  }

  // 搜索知识库（向量+RAG）
  async searchKnowledgeBase(params: {
    query: string;
    category?: string;
    type?: string;
    limit?: number;
  }): Promise<ToolResult> {
    try {
      const { query, category, type, limit = 5 } = params;
      const service = new KnowledgeBaseService();
      const results = await service.search({
        query,
        category,
        type,
        limit,
        minScore: 0.05,
      });

      return {
        success: true,
        data: results.map((r) => ({
          title: r.document.title,
          type: r.document.type,
          category: r.document.category,
          content: r.content,
          score: r.score,
        })),
      };
    } catch (error: any) {
      logger.error('Knowledge base search failed', { error: error.message, params });
      return {
        success: false,
        error: error.message,
      };
    }
  }

  // 清空会话临时 SKU（建单成功后调用）
  private async clearSessionSkus(customerId: string): Promise<void> {
    const conv = await prisma.conversation.findFirst({
      where: { customerId },
      orderBy: { lastMessageAt: 'desc' },
      select: { id: true, context: true },
    });
    if (conv) {
      const ctx = (conv.context as any) || {};
      await prisma.conversation.update({
        where: { id: conv.id },
        data: { context: { ...ctx, sessionSkus: [] } },
      });
    }
  }

  // 创建订单 —— 优先调用外部订单系统，未配置则写本地 DB
  async createOrder(params: {
    customerId: string;
    items?: Array<{ productId?: string; sku?: string; quantity: number }>;
    orderType?: 'sale' | 'appointment' | 'delivery';
    shippingAddress?: any;
    appointmentTime?: string;
    consultedSku?: string;
    summary?: string;
    phoneNumber?: string;
    notes?: string;
  }): Promise<ToolResult> {
    try {
      let { orderType = 'sale', shippingAddress, appointmentTime } = params;
      if (shippingAddress && typeof shippingAddress === 'object') {
        const parts = [
          shippingAddress.addressLine,
          shippingAddress.content,
          shippingAddress.text,
          shippingAddress.fullAddress,
          shippingAddress.full,
          shippingAddress.detail,
          shippingAddress.address,
          shippingAddress.street,
          shippingAddress.addressLine1,
          shippingAddress.addressLine2,
          shippingAddress.district,
          shippingAddress.city,
          shippingAddress.province,
          shippingAddress.state,
          shippingAddress.country,
          shippingAddress.postalCode,
        ].filter(Boolean);
        shippingAddress = parts.join(', ');
        params.shippingAddress = shippingAddress;
      }
      if (orderType === 'delivery' && (!shippingAddress || (typeof shippingAddress === 'string' && shippingAddress.trim().length === 0))) {
        return { success: false, error: 'Delivery orders require a complete shipping address.' };
      }
      if (orderType === 'appointment' && (!appointmentTime || appointmentTime.trim().length === 0)) {
        return { success: false, error: 'Appointment orders require a confirmed appointment time.' };
      }

      const extCfg = await getExternalOrderConfig();
      if (extCfg) {
        return await this.createOrderExternal(params, extCfg);
      }
      return await this.createOrderLocal(params);
    } catch (error: any) {
      logger.error('Order creation failed', { error: error.message, params });
      return { success: false, error: error.message };
    }
  }

  // ── 外部订单系统路径 ─────────────────────────────────────────────
  private async createOrderExternal(
    params: Parameters<ToolExecutor['createOrder']>[0],
    cfg: ExternalOrderConfig
  ): Promise<ToolResult> {
    const {
      customerId,
      items = [],
      orderType = 'sale',
      shippingAddress,
      appointmentTime,
      consultedSku,
      summary,
      phoneNumber,
      notes,
    } = params;

    const headers = buildExtAuthHeaders(cfg);

    // 获取客户信息
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { phoneNumber: true, name: true },
    });
    if (!customer) return { success: false, error: `Customer ${customerId} not found` };

    const phone = phoneNumber || customer.phoneNumber;

    // 解析 SKU → 商品信息（只用于获取 sku 字段传给外部系统）
    const resolvedItems: Array<{ sku: string; quantity: number; productName: string }> = [];
    for (const item of items) {
      let product: any = null;
      if (item.productId) {
        product = await prisma.product.findUnique({ where: { id: item.productId }, select: { sku: true, name: true } });
      } else if (item.sku) {
        product = await prisma.product.findFirst({
          where: { sku: { contains: item.sku, mode: Prisma.QueryMode.insensitive } },
          select: { sku: true, name: true },
        });
      }
      if (!product) return { success: false, error: `Product ${item.productId || item.sku} not found` };
      resolvedItems.push({ sku: product.sku || item.sku || '', quantity: item.quantity, productName: product.name });
    }

    const results: any[] = [];

    for (const resolved of resolvedItems) {
      // 1. 建单前查重
      let dupOrderId: string | null = null;
      try {
        const dupRes = await axios.get(`${cfg.baseUrl}/orders`, {
          headers,
          params: { phone, sku: resolved.sku, status: 'active' },
          timeout: 10000,
        });
        const dupData = dupRes.data;
        const orders: any[] = dupData?.orders || dupData?.data || [];
        if (orders.length > 0) {
          dupOrderId = orders[0].id;
        }
      } catch (err: any) {
        logger.warn('External order dedup check failed, proceeding with create', { error: err.message, sku: resolved.sku });
      }

      if (dupOrderId) {
        // 2a. 存在未完结订单 → 追加备注
        logger.info('External duplicate order detected, appending note', { customerId, extOrderId: dupOrderId, sku: resolved.sku });
        try {
          await axios.patch(
            `${cfg.baseUrl}/orders/${dupOrderId}/notes`,
            {
              note: `[${new Date().toISOString().slice(0, 10)}] ${summary || '客户再次联系'}`,
              cs_customer_id: customerId,
            },
            { headers, timeout: 10000 }
          );
        } catch (err: any) {
          logger.warn('Failed to append note to external order', { error: err.message, extOrderId: dupOrderId });
        }
        results.push({
          sku: resolved.sku,
          extOrderId: dupOrderId,
          duplicateDetected: true,
          message: `已存在未完结订单（外部系统 ID: ${dupOrderId}），已追加本次对话摘要，无需新建。`,
        });
        continue;
      }

      // 2b. 无未完结订单 → 新建
      const payload: Record<string, any> = {
        cs_customer_id: customerId,
        phone_number: phone,
        sku: resolved.sku,
        order_type: orderType,
        quantity: resolved.quantity,
        customer_name: customer.name || undefined,
      };
      if (shippingAddress) payload.shipping_address = typeof shippingAddress === 'string' ? shippingAddress : JSON.stringify(shippingAddress);
      if (appointmentTime) payload.appointment_time = appointmentTime;
      if (summary || appointmentTime) {
        const summaryParts = [summary, appointmentTime ? `预约时间: ${appointmentTime}` : undefined].filter(Boolean);
        payload.summary = summaryParts.join(' | ');
      }
      if (notes)    payload.notes = notes;
      if (consultedSku) payload.consulted_sku = consultedSku;

      const createRes = await axios.post(`${cfg.baseUrl}/orders`, payload, { headers, timeout: 15000 });
      const created = createRes.data;
      logger.info('External order created', { customerId, sku: resolved.sku, extOrderId: created?.id });

      workflowService.trigger('order_created', { customerId, orderId: created?.id, status: 'pending' }).catch((e: any) => {
        logger.error('Workflow trigger failed', { error: e.message });
      });

      results.push({
        sku: resolved.sku,
        extOrderId: created?.id,
        extOrderNumber: created?.order_number,
        status: created?.status || 'pending',
        duplicateDetected: false,
      });
    }

    // 全部处理完毕，清空临时 SKU
    this.clearSessionSkus(customerId).catch((e: any) => {
      logger.error('Failed to clear session SKUs', { error: e.message });
    });

    const anyNew = results.some((r) => !r.duplicateDetected);
    return {
      success: true,
      data: {
        orders: results,
        message: anyNew
          ? `已成功创建 ${results.filter((r) => !r.duplicateDetected).length} 条订单。`
          : '所有商品均已有未完结订单，已追加备注，无需新建。',
      },
    };
  }

  // ── 本地 DB 路径（兜底，未配置外部系统时使用）───────────────────
  private async createOrderLocal(params: Parameters<ToolExecutor['createOrder']>[0]): Promise<ToolResult> {
    const {
      customerId,
      items = [],
      orderType = 'sale',
      shippingAddress,
      appointmentTime,
      consultedSku,
      summary,
      phoneNumber,
      notes,
    } = params;

    logger.debug('Creating order (local DB)', { customerId, itemCount: items.length, orderType });

    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { phoneNumber: true },
    });
    if (!customer) return { success: false, error: `Customer ${customerId} not found` };

    let totalAmount = 0;
    const orderItems: Array<{ productId: string; quantity: number; price: any; subtotal: number }> = [];
    const stockDecrements: Array<{ productId: string; quantity: number }> = [];

    for (const item of items) {
      let product: any = null;
      if (item.productId) {
        product = await prisma.product.findUnique({ where: { id: item.productId } });
      } else if (item.sku) {
        product = await prisma.product.findUnique({ where: { sku: item.sku } });
      }
      if (!product && item.sku) {
        product = await prisma.product.findFirst({
          where: { sku: { contains: item.sku, mode: Prisma.QueryMode.insensitive } },
        });
      }
      if (!product) return { success: false, error: `Product ${item.productId || item.sku} not found` };

      const itemTotal = product.price.toNumber() * item.quantity;
      totalAmount += itemTotal;
      orderItems.push({ productId: product.id, quantity: item.quantity, price: product.price, subtotal: itemTotal });

      if (orderType !== 'appointment') {
        if (product.stock < item.quantity) return { success: false, error: `Insufficient stock for ${product.name}` };
        stockDecrements.push({ productId: product.id, quantity: item.quantity });
      }
    }

    const orderNumber = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    // Duplicate check and order creation are in the same transaction to prevent TOCTOU race conditions
    const { order, duplicate } = await prisma.$transaction(async (tx) => {
      for (const orderItem of orderItems) {
        const existing = await tx.order.findFirst({
          where: {
            customerId,
            status: { in: ['pending', 'appointment_pending'] },
            items: { some: { productId: orderItem.productId } },
          },
          orderBy: { createdAt: 'desc' },
          include: {
            items: { include: { product: { select: { name: true, sku: true, price: true, imageUrl: true } } } },
          },
        });
        if (existing) {
          if (summary) {
            const appendedNote = [existing.notes, `[追加摘要 ${new Date().toISOString().slice(0, 10)}] ${summary}`]
              .filter(Boolean)
              .join('\n');
            await tx.order.update({ where: { id: existing.id }, data: { notes: appendedNote } });
          }
          return { order: null, duplicate: existing };
        }
      }

      // Re-validate stock inside the transaction before decrementing
      for (const { productId, quantity } of stockDecrements) {
        const product = await tx.product.findUnique({ where: { id: productId }, select: { stock: true, name: true } });
        if (product && product.stock < quantity) {
          throw new Error(`Insufficient stock for product ${productId}: ${product.stock} available, ${quantity} requested`);
        }
      }

      const created = await tx.order.create({
        data: {
          orderNumber,
          customerId,
          orderType,
          totalAmount,
          status: orderType === 'appointment' ? 'appointment_pending' : 'pending',
          shippingAddress,
          consultedSku,
          summary: [summary, appointmentTime ? `预约时间: ${appointmentTime}` : undefined].filter(Boolean).join(' | ') || undefined,
          phoneNumber: phoneNumber || customer.phoneNumber,
          notes,
          items: orderItems.length > 0 ? { create: orderItems } : undefined,
        },
        include: {
          items: { include: { product: { select: { name: true, sku: true, price: true, imageUrl: true } } } },
        },
      });
      for (const { productId, quantity } of stockDecrements) {
        await tx.product.update({ where: { id: productId }, data: { stock: { decrement: quantity } } });
      }
      return { order: created, duplicate: null };
    });

    if (duplicate) {
      logger.info('Duplicate order detected (local), appended summary', { customerId, existingOrderId: duplicate.id });
      return {
        success: true,
        data: {
          ...this.sanitizeOrder(duplicate),
          duplicateDetected: true,
          message: `已存在未完结订单 ${duplicate.orderNumber}，已追加本次对话摘要，无需新建。`,
        },
      };
    }

    // order is guaranteed non-null here (duplicate was null)
    workflowService.trigger('order_created', { customerId, orderId: order!.id, status: order!.status }).catch((e: any) => {
      logger.error('Workflow trigger failed', { error: e.message });
    });

    this.clearSessionSkus(customerId).catch((e: any) => {
      logger.error('Failed to clear session SKUs', { error: e.message });
    });

    return { success: true, data: this.sanitizeOrder(order!) };
  }

  // 列出客户标签（返回 id 数组，便于工具识别）
  async listCustomerTags(params: { customerId: string }): Promise<ToolResult> {
    try {
      const { customerId } = params;
      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { tags: true },
      });
      if (!customer) {
        return { success: false, error: 'Customer not found' };
      }
      const tags = [...new Set((customer.tags || []) as string[])].filter((t) => !isInternalTag(t));
      return { success: true, data: tags };
    } catch (error: any) {
      logger.error('List customer tags failed', { error: error.message, params });
      return { success: false, error: error.message };
    }
  }

  // 添加客户标签
  async addCustomerTag(params: {
    customerId: string;
    tag: string;
    allowInternal?: boolean;
  }): Promise<ToolResult> {
    try {
      const { customerId, tag, allowInternal } = params;
      if (!tag || !tag.trim()) return { success: false, error: 'Tag is required' };

      if (!allowInternal && isInternalTag(tag)) {
        return { success: false, error: 'Tags starting with intent:/sku:/phone:/time: are reserved for system-managed data. Use update_customer_info for contact details, and add_customer_tag for custom business tags only.' };
      }

      logger.debug('Adding customer tag', { customerId, tag });

      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { tags: true },
      });

      if (!customer) {
        return {
          success: false,
          error: 'Customer not found',
        };
      }

      const tagIds = await tagService.ensureTags([tag]);
      const tagId = tagIds[0];
      const currentTags = customer.tags || [];
      if (currentTags.includes(tagId)) {
        return {
          success: true,
          data: { customerId, tags: currentTags },
        };
      }

      const updated = await prisma.customer.update({
        where: { id: customerId },
        data: {
          tags: {
            push: tagId,
          },
        },
        select: { tags: true },
      });

      return {
        success: true,
        data: { customerId, tags: (updated.tags || []).filter((t: any) => !isInternalTag(String(t))) },
      };
    } catch (error: any) {
      logger.error('Add customer tag failed', { error: error.message, params });
      return {
        success: false,
        error: error.message,
      };
    }
  }

  // 更新客户标签：若目标标签不在当前客户标签中，返回错误并提示先 list
  async updateCustomerTag(params: {
    customerId: string;
    oldTag: string;
    newTag: string;
  }): Promise<ToolResult> {
    try {
      const { customerId, oldTag, newTag } = params;
      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { tags: true },
      });
      if (!customer) return { success: false, error: 'Customer not found' };

      const currentTagIds = [...new Set((customer.tags || []) as string[])];
      const normalizedOld = oldTag.trim().toLowerCase();

      // 优先按 id 匹配；若是名称，需要读取当前客户标签定义来比对
      let matchedId = currentTagIds.find((id) => id.toLowerCase() === normalizedOld);
      if (!matchedId) {
        const currentTags = await prisma.tag.findMany({
          where: { id: { in: currentTagIds } },
          select: { id: true, name: true },
        });
        matchedId = currentTags.find((t) => t.name.toLowerCase() === normalizedOld)?.id;
      }

      if (!matchedId) {
        return {
          success: false,
          error: `Tag "${oldTag}" not found on this customer. Call list_customer_tags first, then retry update_customer_tag.`,
        };
      }
      if (isInternalTag(matchedId)) {
        return { success: false, error: 'Internal system tags cannot be renamed via this tool' };
      }

      const newTagIds = await tagService.ensureTags([newTag]);
      const newTagId = newTagIds[0];
      if (isInternalTag(newTagId)) {
        return { success: false, error: 'Tags starting with intent:/sku:/phone:/time: are reserved for system-managed data' };
      }
      if (newTagId === matchedId) {
        return { success: true, data: { tags: currentTagIds.filter((t) => !isInternalTag(t)) } };
      }

      const tags = currentTagIds.map((id) => (id === matchedId ? newTagId : id));
      const updated = await prisma.customer.update({
        where: { id: customerId },
        data: { tags: { set: [...new Set(tags)] } },
        select: { tags: true },
      });
      return { success: true, data: { customerId, tags: (updated.tags || []).filter((t: any) => !isInternalTag(String(t))) } };
    } catch (error: any) {
      logger.error('Update customer tag failed', { error: error.message, params });
      return { success: false, error: error.message };
    }
  }

  // 删除客户标签：若目标标签不在当前客户标签中，返回错误并提示先 list
  async deleteCustomerTag(params: {
    customerId: string;
    tag: string;
  }): Promise<ToolResult> {
    try {
      const { customerId, tag } = params;
      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { tags: true },
      });
      if (!customer) return { success: false, error: 'Customer not found' };

      const currentTagIds = [...new Set((customer.tags || []) as string[])];
      const normalizedTag = tag.trim().toLowerCase();

      let matchedId = currentTagIds.find((id) => id.toLowerCase() === normalizedTag);
      if (!matchedId) {
        const currentTags = await prisma.tag.findMany({
          where: { id: { in: currentTagIds } },
          select: { id: true, name: true },
        });
        matchedId = currentTags.find((t) => t.name.toLowerCase() === normalizedTag)?.id;
      }

      if (!matchedId) {
        return {
          success: false,
          error: `Tag "${tag}" not found on this customer. Call list_customer_tags first, then retry delete_customer_tag.`,
        };
      }
      if (isInternalTag(matchedId)) {
        return { success: false, error: 'Internal system tags cannot be deleted via this tool' };
      }

      const tags = currentTagIds.filter((id) => id !== matchedId);
      const updated = await prisma.customer.update({
        where: { id: customerId },
        data: { tags: { set: tags } },
        select: { tags: true },
      });
      return { success: true, data: { customerId, tags: (updated.tags || []).filter((t: any) => !isInternalTag(String(t))) } };
    } catch (error: any) {
      logger.error('Delete customer tag failed', { error: error.message, params });
      return { success: false, error: error.message };
    }
  }

  // 创建/更新标签定义（id 可包含中文）
  async createTag(params: {
    id: string;
    name?: string;
    color?: string;
  }): Promise<ToolResult> {
    try {
      const { id, name, color } = params;
      if (!id?.trim()) return { success: false, error: 'Tag id is required' };
      const tag = await tagService.createTag({ id: id.trim(), name: name || id, color });
      return { success: true, data: tag };
    } catch (error: any) {
      logger.error('Create tag failed', { error: error.message, params });
      return { success: false, error: error.message };
    }
  }

  // 列出所有标签定义
  async listTags(): Promise<ToolResult> {
    try {
      const tags = await tagService.listTags();
      return { success: true, data: tags };
    } catch (error: any) {
      logger.error('List tags failed', { error: error.message });
      return { success: false, error: error.message };
    }
  }

  // 列出数据库中所有产品标签并去重
  async listProductTags(): Promise<ToolResult> {
    try {
      const rows = (await prisma.$queryRawUnsafe<{ tag: string }[]>(
        `SELECT DISTINCT unnest(tags) as tag FROM products WHERE array_length(tags, 1) > 0`
      )) || [];
      return { success: true, data: rows.map((r) => r.tag).sort() };
    } catch (error: any) {
      logger.error('List product tags failed', { error: error.message });
      return { success: false, error: error.message };
    }
  }

  // 调用外部网络/产品搜索 API
  async searchExternalNetwork(params: {
    query: string;
    limit?: number;
  }): Promise<ToolResult> {
    try {
      const { query, limit = 5 } = params;
      const config = await prisma.externalApiConfig.findFirst({
        where: { isActive: true },
      });
      if (!config) {
        return { success: false, error: 'No active external API configured' };
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(config.headers as Record<string, string> || {}),
      };
      if (config.apiKey) {
        headers['Authorization'] = `Bearer ${config.apiKey}`;
      }

      // 支持 baseUrl 中的模板变量，例如 https://api.example.com/search?q={{query}}&limit={{limit}}
      let url = config.baseUrl;
      const hasTemplate = url.includes('{{query}}');
      const queryParam = config.queryParam || 'q';

      if (hasTemplate) {
        url = url.replace(/\{\{query\}\}/g, encodeURIComponent(query));
        url = url.replace(/\{\{limit\}\}/g, String(limit));
      } else {
        const separator = url.includes('?') ? '&' : '?';
        url = `${url}${separator}${queryParam}=${encodeURIComponent(query)}&limit=${limit}`;
      }

      const method = config.method?.toUpperCase() === 'POST' ? 'post' : 'get';
      let body: any;
      if (config.bodyTemplate) {
        const rendered = config.bodyTemplate
          .replace(/\{\{query\}\}/g, query)
          .replace(/\{\{limit\}\}/g, String(limit));
        try {
          body = JSON.parse(rendered);
        } catch (error: any) {
          logger.error('External network body template is not valid JSON', { bodyTemplate: config.bodyTemplate, error: error.message });
          return { success: false, error: 'External network body template is not valid JSON' };
        }
      }

      const response =
        method === 'post'
          ? await axios.post(url, body, { headers, timeout: 10000 })
          : await axios.get(url, { headers, timeout: 10000 });

      let data = response.data;

      // 支持 resultPath 提取结果，例如 "products" 或 "data.items"
      if (config.resultPath) {
        const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
        const keys = config.resultPath.split('.');
        for (const key of keys) {
          if (FORBIDDEN_KEYS.has(key)) {
            return { success: false, error: `Invalid resultPath: "${key}" is a reserved key` };
          }
          if (data && typeof data === 'object') {
            data = (data as Record<string, unknown>)[key];
          }
        }
      }

      const results = Array.isArray(data) ? data.slice(0, limit) : data;

      return { success: true, data: results };
    } catch (error: any) {
      logger.error('External network search failed', { error: error.message, params });
      return { success: false, error: error.message };
    }
  }

  // 读取客户 Agent 记忆
  async getCustomerMemory(params: { customerId: string; tag?: string; limit?: number }): Promise<ToolResult> {
    try {
      const { customerId, tag, limit = 10 } = params;
      const where: any = { customerId };
      if (tag) where.tags = { has: tag };
      const rows = await prisma.customerMemory.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        take: limit,
      });
      return { success: true, data: rows.map((r) => ({ id: r.id, content: r.content, tags: r.tags })) };
    } catch (error: any) {
      logger.error('Get customer memory failed', { error: error.message, params });
      return { success: false, error: error.message };
    }
  }

  // 写入/更新客户 Agent 记忆（memoryId 更新时先 read 校验归属）
  async updateCustomerMemory(params: {
    customerId: string;
    content: string;
    memoryId?: string;
    tags?: string[];
  }): Promise<ToolResult> {
    try {
      const { customerId, content, memoryId, tags } = params;
      if (!content) return { success: false, error: 'content is required' };
      if (memoryId) {
        const existing = await prisma.customerMemory.findUnique({ where: { id: memoryId } });
        if (!existing || existing.customerId !== customerId) {
          return {
            success: false,
            error: `Memory ${memoryId} not found for this customer. Call get_customer_memory first.`,
          };
        }
        const mergedTags = tags !== undefined ? tags : existing.tags;
        const updated = await prisma.customerMemory.update({
          where: { id: memoryId },
          data: { content, tags: mergedTags },
        });
        return { success: true, data: updated };
      }
      const created = await prisma.customerMemory.create({
        data: { customerId, content, tags: tags || [], source: 'agent' },
      });
      return { success: true, data: created };
    } catch (error: any) {
      logger.error('Update customer memory failed', { error: error.message, params });
      return { success: false, error: error.message };
    }
  }

  // 发送产品图片到客户 WhatsApp
  async sendProductImage(params: {
    customerId: string;
    productId?: string;
    sku?: string;
    query?: string;
    caption?: string;
  }): Promise<ToolResult> {
    try {
      const { customerId, productId, sku, query, caption } = params;
      let product: any = null;
      if (productId) {
        product = await prisma.product.findUnique({ where: { id: productId } });
      }
      if (!product && sku) {
        product = await prisma.product.findFirst({ where: { sku } });
      }
      if (!product && query) {
        product = await prisma.product.findFirst({
          where: { name: { contains: query, mode: Prisma.QueryMode.insensitive } },
        });
      }
      if (!product) {
        return { success: false, error: 'Product not found' };
      }
      if (!product.imageUrl) {
        return { success: false, error: 'Product has no image' };
      }

      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { phoneNumber: true },
      });
      if (!customer?.phoneNumber) {
        return { success: false, error: 'Customer phone number not found' };
      }

      const conversation = await prisma.conversation.findFirst({
        where: { customerId },
        orderBy: { lastMessageAt: 'desc' },
        select: { lastCustomerMessageAt: true },
      });

      const sender = new WhatsAppSenderService();
      const result = await sender.sendImage(
        customer.phoneNumber,
        product.imageUrl,
        caption || product.name,
        conversation?.lastCustomerMessageAt || undefined
      );
      const isTestMode = (result as any).testMode === true;
      return { success: result.sent || isTestMode, data: { productId: product.id, imageUrl: product.imageUrl, ...result } };
    } catch (error: any) {
      logger.error('Send product image failed', { error: error.message, params });
      return { success: false, error: error.message };
    }
  }

  // 等待客户继续输入（默认最多 1 次，超过最大等待秒数后重置）
  async waitForCustomer(params: { customerId: string; reason?: string; maxCount?: number; maxSeconds?: number }): Promise<ToolResult> {
    try {
      const { customerId, reason, maxCount, maxSeconds } = params;
      const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { phoneNumber: true } });
      if (!customer?.phoneNumber) {
        return { success: false, error: 'Customer not found' };
      }

      let conversation = await prisma.conversation.findFirst({
        where: { customerId },
        orderBy: { lastMessageAt: 'desc' },
      });

      const context = (conversation?.context as any) || {};
      const now = Date.now();
      const limit = maxCount || 1;

      // 如果上一次等待已超过最大等待秒数，说明客户没有继续，重置计数
      if (context.waitForCustomerUntil && now > context.waitForCustomerUntil) {
        context.waitForCustomerCount = 0;
      }

      const count = (context.waitForCustomerCount || 0) + 1;

      if (count > limit) {
        return {
          success: false,
          error: `You have already waited ${limit} time(s). You must provide a final reply or ask a clarifying question now.`,
        };
      }

      context.waitForCustomerCount = count;
      context.waitForCustomerUntil = now + (maxSeconds || 10) * 1000;

      if (!conversation) {
        conversation = await prisma.conversation.create({
          data: {
            customerId,
            messages: [],
            context,
            status: 'unread',
          },
        });
      } else {
        await prisma.conversation.update({ where: { id: conversation.id }, data: { context } });
      }

      return { success: true, data: { waitForCustomer: true, count, reason, maxSeconds: maxSeconds || 10 } };
    } catch (error: any) {
      logger.error('Wait for customer failed', { error: error.message, params });
      return { success: false, error: error.message };
    }
  }

  // 读取客户信息（修改前必须先 read）
  async getCustomerInfo(params: { customerId: string }): Promise<ToolResult> {
    try {
      const { customerId } = params;
      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { name: true, phoneNumber: true, email: true },
      });
      if (!customer) return { success: false, error: 'Customer not found' };
      return { success: true, data: customer };
    } catch (error: any) {
      logger.error('Get customer info failed', { error: error.message, params });
      return { success: false, error: error.message };
    }
  }

  // 更新客户信息（name/email/phone；内部 notes 仅用于备份电话，不暴露给 LLM）
  async updateCustomerInfo(params: {
    customerId: string;
    name?: string;
    email?: string;
    phoneNumber?: string;
  }): Promise<ToolResult> {
    try {
      const { customerId, name, email, phoneNumber } = params;
      const existing = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { name: true, phoneNumber: true, email: true, notes: true },
      });
      if (!existing) return { success: false, error: 'Customer not found' };

      const data: any = {};
      if (name !== undefined && name.trim()) data.name = name.trim();
      if (email !== undefined && email.trim()) data.email = email.trim();

      if (phoneNumber !== undefined && phoneNumber.trim()) {
        const normalized = phoneNumber.trim();
        const digits = normalized.replace(/\D/g, '');
        if (digits.length >= 7 && digits.length <= 15) {
          const conflict = await prisma.customer.findFirst({
            where: { phoneNumber: normalized, id: { not: customerId } },
          });
          if (conflict) {
            const extra = `备用电话: ${normalized}`;
            data.notes = data.notes ? `${data.notes}\n${extra}` : `${existing.notes || ''}\n${extra}`.trim();
          } else {
            data.phoneNumber = normalized;
          }
        }
      }

      if (Object.keys(data).length === 0) {
        return { success: true, data: { message: 'No fields to update' } };
      }

      const updated = await prisma.customer.update({
        where: { id: customerId },
        data,
        select: { id: true, name: true, phoneNumber: true, email: true },
      });
      return { success: true, data: updated };
    } catch (error: any) {
      logger.error('Update customer info failed', { error: error.message, params });
      return { success: false, error: error.message };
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
      case 'create_order':
        return this.createOrder(params);
      case 'add_customer_tag':
        return this.addCustomerTag(params);
      case 'update_customer_tag':
        return this.updateCustomerTag(params);
      case 'delete_customer_tag':
        return this.deleteCustomerTag(params);
      case 'list_customer_tags':
        return this.listCustomerTags(params);
      case 'create_tag':
        return this.createTag(params);
      case 'list_tags':
        return this.listTags();
      case 'list_product_tags':
        return this.listProductTags();
      case 'get_customer_memory':
        return this.getCustomerMemory(params);
      case 'update_customer_memory':
        return this.updateCustomerMemory(params);
      case 'search_knowledge':
        return this.searchKnowledgeBase(params);
      case 'search_external_network':
        return this.searchExternalNetwork(params);
      case 'send_product_image':
        return this.sendProductImage(params);
      case 'wait_for_customer':
        return this.waitForCustomer(params);
      case 'get_customer_info':
        return this.getCustomerInfo(params);
      case 'update_customer_info':
        return this.updateCustomerInfo(params);
      default:
        return {
          success: false,
          error: `Unknown tool: ${toolName}`,
        };
    }
  }

  // 只向业务模型返回订单安全字段，避免泄露 phone/notes；保留 shippingAddress 方便 LLM 确认
  private sanitizeOrder(order: any): any {
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      orderType: order.orderType,
      status: order.status,
      totalAmount: order.totalAmount?.toNumber ? order.totalAmount.toNumber() : Number(order.totalAmount),
      shippingAddress: order.shippingAddress,
      items: (order.items || []).map((item: any) => ({
        id: item.id,
        productName: item.product?.name,
        sku: item.product?.sku,
        quantity: item.quantity,
        price: item.price?.toNumber ? item.price.toNumber() : Number(item.price),
        subtotal: item.subtotal?.toNumber ? item.subtotal.toNumber() : Number(item.subtotal),
      })),
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }
}
