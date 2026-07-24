import prisma from '../config/database';
import { logger } from '../utils/logger';
import { pinyin } from 'pinyin';

const DEFAULT_TAGS: Record<string, { name: string; color?: string }> = {
  whatsapp: { name: 'WhatsApp', color: 'green' },
  new_customer: { name: '新客户', color: 'blue' },
  vip: { name: 'VIP', color: 'gold' },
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
      select: { id: true },
    });
    const existingIds = new Set(existing.map((t) => t.id));

    const toCreate = values
      .map((v, i) => ({ id: normalized[i], original: v }))
      .filter((t) => !existingIds.has(t.id));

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
    if (lower.startsWith('phone:')) return `电话: ${trimmed.slice(6).trim()}`;
    if (lower.startsWith('sku:')) return `SKU: ${trimmed.slice(4).trim().toUpperCase()}`;
    if (lower.startsWith('intent:')) return `意向: ${trimmed.slice(7).trim()}`;
    if (lower.startsWith('time:')) return `时间: ${trimmed.slice(5).trim()}`;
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
