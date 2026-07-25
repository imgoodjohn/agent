import prisma from '../config/database';
import { logger } from '../utils/logger';
import { pinyin } from 'pinyin';

const DEFAULT_TAGS: Record<string, { name: string; color?: string }> = {
  whatsapp: { name: 'WhatsApp来源', color: 'green' },
  new_customer: { name: '新客户', color: 'blue' },
  vip: { name: 'VIP客户', color: 'gold' },
  simulated: { name: '模拟', color: 'orange' },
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
   * 如果是纯英文 id 已存在则跳过；否则按规则生成 slug id 并创建记录。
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

    // 如果已有标签的展示名称跟规则不一致，自动更新为最新的中文名
    for (const { id } of values.map((v, i) => ({ id: normalized[i], original: v }))) {
      const existingTag = existingMap.get(id);
      if (!existingTag) continue;
      const expectedName = DEFAULT_TAGS[id]?.name || this.formatTagName(existingTag.id);
      if (expectedName !== existingTag.name) {
        try {
          await prisma.tag.update({ where: { id }, data: { name: expectedName } });
        } catch (error: any) {
          logger.error('Update tag name failed', { id, error: error.message });
        }
      }
    }

    return normalized;
  }

  async listTags(): Promise<{ id: string; name: string; color?: string | null }[]> {
    return prisma.tag.findMany({ orderBy: { createdAt: 'desc' } });
  }

  /**
   * 创建或更新一个标签定义。id 支持中文，name 用于展示。
   */
  async createTag(input: { id: string; name: string; color?: string }) {
    const id = input.id.trim().slice(0, 50);
    const name = input.name.trim() || id;
    const color = input.color?.trim() || undefined;

    return prisma.tag.upsert({
      where: { id },
      create: { id, name, color },
      update: { name, color },
    });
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
