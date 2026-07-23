import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import prisma from '../config/database';
import { logger } from '../utils/logger';
import { EmailService } from './email.service';

export class ExportService {
  private emailService = new EmailService();

  async exportLeads(date?: Date, adminEmail?: string): Promise<{ filePath: string; recordCount: number; emailed: boolean }> {
    const targetDate = date || new Date();
    targetDate.setHours(0, 0, 0, 0);
    const nextDate = new Date(targetDate);
    nextDate.setDate(nextDate.getDate() + 1);

    const conversations = await prisma.conversation.findMany({
      where: {
        createdAt: { gte: targetDate, lt: nextDate },
      },
      include: {
        customer: {
          select: {
            phoneNumber: true,
            tags: true,
          },
        },
      },
    });

    const rows: any[] = [];

    for (const conv of conversations) {
      const messages = (conv.messages as any[]) || [];
      const customerMsg = messages.find((m: any) => m.from === 'customer') || {};
      const aiMsg = messages.find((m: any) => m.from === 'ai') || {};

      rows.push({
        phone: conv.customer.phoneNumber,
        originalMessage: customerMsg.content || '',
        translation: aiMsg.contentZh || '',
        tags: (conv.customer.tags || []).join('|'),
        intent: aiMsg.metadata?.intent || '',
      });
    }

    const dir = join(process.cwd(), 'exports');
    await mkdir(dir, { recursive: true });
    const fileName = `leads-${targetDate.toISOString().split('T')[0]}.csv`;
    const filePath = join(dir, fileName);

    const header = ['phone', 'originalMessage', 'translation', 'tags', 'intent'];
    const lines = rows.map((r) =>
      header.map((h) => `"${String(r[h]).replace(/"/g, '""')}"`).join(',')
    );
    const csv = [header.join(','), ...lines].join('\n');

    await writeFile(filePath, csv, 'utf-8');

    const leadExport = await prisma.leadExport.create({
      data: {
        filePath,
        recordCount: rows.length,
      },
    });

    let emailed = false;
    if (adminEmail) {
      const result = await this.emailService.sendMail(
        adminEmail,
        `Daily lead export ${fileName}`,
        `Attached is the daily lead export with ${rows.length} records.`,
        [{ filename: fileName, path: filePath }]
      );
      emailed = result.sent;
      if (emailed) {
        await prisma.leadExport.update({
          where: { id: leadExport.id },
          data: { emailed: true, sentTo: adminEmail },
        });
      }
    }

    logger.info('Lead export generated', { filePath, recordCount: rows.length });
    return { filePath, recordCount: rows.length, emailed };
  }
}
