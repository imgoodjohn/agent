import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import prisma from '../config/database';
import { logger } from '../utils/logger';
import { EmailService } from './email.service';
import { leadsReportEmail } from '../utils/emailTemplates';

function escapeCsv(value: any): string {
  const str = String(value ?? '').replace(/"/g, '""');
  return `"${str}"`;
}

function rowsToCsv(header: string[], rows: Record<string, any>[]): string {
  const lines = rows.map((r) => header.map((h) => escapeCsv(r[h])).join(','));
  return [header.join(','), ...lines].join('\n');
}

export interface DateRange {
  startDate?: Date;
  endDate?: Date;
}

export class ExportService {
  private emailService = new EmailService();

  private resolveDateRange(range?: DateRange): { gte: Date; lt: Date } {
    let gte = range?.startDate ? new Date(range.startDate) : new Date();
    gte.setHours(0, 0, 0, 0);
    let lt = range?.endDate ? new Date(range.endDate) : new Date(gte);
    if (!range?.endDate) {
      lt.setDate(lt.getDate() + 1);
    } else {
      lt.setDate(lt.getDate() + 1);
      lt.setHours(0, 0, 0, 0);
    }
    return { gte, lt };
  }

  async exportLeads(range?: DateRange, adminEmail?: string, fileName?: string): Promise<{ filePath: string; recordCount: number; emailed: boolean }> {
    const dateRange = this.resolveDateRange(range);
    const fileDate = dateRange.gte.toISOString().split('T')[0];

    const conversations = await prisma.conversation.findMany({
      where: {
        createdAt: { gte: dateRange.gte, lt: dateRange.lt },
      },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            phoneNumber: true,
            tags: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const header = [
      'conversationId',
      'customerId',
      'name',
      'phone',
      'status',
      'tags',
      'firstMessage',
      'firstMessageZh',
      'lastMessage',
      'lastMessageZh',
      'intent',
      'sku',
      'assignedTo',
      'createdAt',
      'lastMessageAt',
    ];

    const rows: Record<string, any>[] = [];

    for (const conv of conversations) {
      const messages = ((conv.messages as any[]) || []).slice().sort((a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
      const first = messages[0] || {};
      const last = messages[messages.length - 1] || {};
      const customerTags = (conv.customer.tags || []) as string[];
      const intentTag = customerTags.find((t) => t.startsWith('intent:') || t.startsWith('意向：'));
      const skuTag = customerTags.find((t) => t.startsWith('sku:') || t.startsWith('SKU：'));

      rows.push({
        conversationId: conv.id,
        customerId: conv.customer.id,
        name: conv.customer.name || '',
        phone: conv.customer.phoneNumber || '',
        status: conv.status,
        tags: customerTags.join('|'),
        firstMessage: first.content || '',
        firstMessageZh: first.contentZh || '',
        lastMessage: last.content || '',
        lastMessageZh: last.contentZh || '',
        intent: intentTag ? intentTag.replace(/^intent[:：]/, '').replace(/^意向[:：]/, '') : '',
        sku: skuTag ? skuTag.replace(/^sku[:：]/i, '').replace(/^SKU[:：]/, '') : '',
        assignedTo: conv.assignedTo || '',
        createdAt: conv.createdAt.toISOString(),
        lastMessageAt: conv.lastMessageAt ? conv.lastMessageAt.toISOString() : '',
      });
    }

    const dir = join(process.cwd(), 'exports');
    await mkdir(dir, { recursive: true });
    const name = fileName || `leads-${fileDate}.csv`;
    const filePath = join(dir, name);
    const csv = rowsToCsv(header, rows);
    await writeFile(filePath, csv, 'utf-8');

    const leadExport = await prisma.leadExport.create({
      data: { filePath, recordCount: rows.length },
    });

    let emailed = false;
    if (adminEmail) {
      const html = leadsReportEmail({ date: fileDate, recordCount: rows.length, filename: name });
      const result = await this.emailService.sendMail(
        adminEmail,
        `每日线索日报 ${name}`,
        `附件为 ${fileDate} 的线索日报，共 ${rows.length} 条记录。`,
        [{ filename: name, path: filePath }],
        html
      );
      emailed = result.sent;
      if (emailed) {
        await prisma.leadExport.update({
          where: { id: leadExport.id },
          data: { emailed: true, sentTo: adminEmail },
        });
      }
    }

    logger.info('Lead export generated', { filePath, recordCount: rows.length, emailed });
    return { filePath, recordCount: rows.length, emailed };
  }

  async listLeadExports() {
    return prisma.leadExport.findMany({ orderBy: { createdAt: 'desc' } });
  }
}
