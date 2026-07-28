import prisma from '../config/database';
import { logger } from '../utils/logger';
import { pinyin } from 'pinyin';

const DEFAULT_TAGS: Record<string, { name: string; color?: string }> = {
  new_customer: { name: '新客户', color: 'blue' },
  vip: { name: 'VIP客户', color: 'gold' },
};

const INTENT_NAME_MAP: Record<string, string> = {
  purchase_request: '购买意向',
  product_purchase: '购买意向',
  purchase_intent: '购买意向',
  create_order: '创建订单',
  confirm_shipping_address: '确认收货地址',
  shipping_address: '收货地址',
  product_inquiry: '产品咨询',
  price_inquiry: '价格咨询',
  stock_inquiry: '库存咨询',
  complaint: '投诉',
  refund: '退款',
  delivery: '派送',
  appointment: '预约',
  other: '其他',
};

export class TagService {
  /**
   * 确保传入的 tag ids/原始名称在 Tag 表中都有记录。
   * 固定 DEFAULT_TAGS / INTENT_NAME_MAP 与数据库合并：
   * - 数据库中已存在该 id 的标签，以数据库 name 为准，不再覆盖。
   * - 不存在时，用固定 map 生成 name 并创建。
   * 返回规范后的 tag id 数组。
   */
  async ensureTags(values: string[]): Promise<string[]> {
    const normalized = values.map((v) => this.toId(v));
    const existing = await prisma.tag.findMany({
      where: { id: { in: normalized } },
      select: { id: true, name: true },
    });
    const existingMap = new Map(existing.map((t) => [t.id, t]));

    const toCreate = values
      .map((v, i) => ({ id: normalized[i], original: v }))
      .filter((t) => !existingMap.has(t.id));

    if (toCreate.length > 0) {
      try {
        await prisma.tag.createMany({
          data: toCreate.map((t) => ({
            id: t.id,
            name: DEFAULT_TAGS[t.id]?.name || this.formatTagName(t.original),
            color: DEFAULT_TAGS[t.id]?.color || undefined,
          })),
          skipDuplicates: true,
        });
      } catch (error: any) {
        logger.error('Create tags failed', { error: error.message });
      }
    }

    return normalized;
  }

  async listTags(): Promise<{ id: string; name: string; color?: string | null }[]> {
    return prisma.tag.findMany({ orderBy: { createdAt: 'desc' } });
  }

  /**
   * 创建或更新一个标签定义。id 会统一归一化为 ASCII slug，name 用于展示。
   */
  async createTag(input: { id: string; name: string; color?: string }) {
    const rawId = input.id.trim();
    const id = this.toId(rawId).slice(0, 50);
    const name = input.name.trim() || rawId || id;
    const color = input.color?.trim() || undefined;

    return prisma.tag.upsert({
      where: { id },
      create: { id, name, color },
      update: { name, color },
    });
  }

  async updateTag(id: string, input: { name?: string; color?: string }): Promise<{ id: string; name: string; color?: string | null }> {
    const data: any = {};
    if (input.name !== undefined) data.name = input.name.trim() || id;
    if (input.color !== undefined) data.color = input.color?.trim() || null;
    return prisma.tag.update({ where: { id }, data });
  }

  async deleteTag(id: string): Promise<void> {
    await prisma.tag.delete({ where: { id } });
  }

  /**
   * 把输入（id 或 name）解析为 tag id。优先精确匹配 id，再按 name 查找。
   */
  async resolveTagId(value: string): Promise<string | null> {
    const id = this.toId(value);
    const tag = await prisma.tag.findFirst({
      where: { OR: [{ id }, { name: { equals: value.trim(), mode: 'insensitive' } }] },
      select: { id: true },
    });
    return tag?.id || null;
  }

  private toId(value: string): string {
    const trimmed = value.trim();
    const asciiSlug = trimmed
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_\-:+]/g, '');
    if (asciiSlug) return asciiSlug.slice(0, 50);
    const py = this.pinyinSlug(trimmed);
    if (py) return py.slice(0, 50);
    return trimmed.toLowerCase().replace(/\s+/g, '_').slice(0, 50);
  }

  private formatTagName(original: string): string {
    const trimmed = original.trim();
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('phone:')) return `电话：${trimmed.slice(6).trim()}`;
    if (lower.startsWith('sku:')) return `商品：${trimmed.slice(4).trim().toUpperCase()}`;
    if (lower.startsWith('intent:')) {
      const value = trimmed.slice(7).trim().toLowerCase();
      return INTENT_NAME_MAP[value] || '意向';
    }
    if (lower.startsWith('time:')) return `时间：${trimmed.slice(5).trim()}`;
    return this.toName(trimmed);
  }

  private pinyinSlug(value: string): string {
    try {
      const result = pinyin(value, { style: 'normal' });
      return result
        .map((item: any) => (Array.isArray(item) ? item[0] : String(item)))
        .join('')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
    } catch {
      return '';
    }
  }

  private toName(value: string): string {
    return value.trim() || '未命名标签';
  }
}

export const tagService = new TagService();
