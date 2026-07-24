import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import prisma from '../config/database';
import { logger } from '../utils/logger';
import { EmailService } from './email.service';

function escapeCsv(value: any): string {
  const str = String(value ?? '').replace(/"/g, '""');
  return `"${str}"`;
}

function rowsToCsv(header: string[], rows: Record<string, any>[]): string {
  const lines = rows.map((r) => header.map((h) => escapeCsv(r[h])).join(','));
  return [header.join(','), ...lines].join('\n');
}

export class ReportService {
  private emailService = new EmailService();

  async generateDailyMetaReport(date?: Date, adminEmail?: string): Promise<{ filePath: string; recordCount: number; emailed: boolean }> {
    const targetDate = date ? new Date(date) : new Date();
    targetDate.setHours(0, 0, 0, 0);

    const reports = await prisma.metaAdReport.findMany({
      where: { reportDate: targetDate },
      include: { account: { select: { name: true, accountId: true } } },
      orderBy: { accountId: 'asc' },
    });

    const header = [
      'accountName',
      'accountId',
      'reportDate',
      'spend',
      'impressions',
      'clicks',
      'leads',
      'conversions',
      'conversionValue',
      'cpl',
      'ctr',
      'cpc',
      'roas',
    ];

    const rows = reports.map((r) => ({
      accountName: r.account?.name || '',
      accountId: r.account?.accountId || r.accountId,
      reportDate: r.reportDate.toISOString().split('T')[0],
      spend: r.spend.toString(),
      impressions: r.impressions,
      clicks: r.clicks,
      leads: r.leads,
      conversions: r.conversions,
      conversionValue: r.conversionValue?.toString() || '',
      cpl: r.cpl?.toString() || '',
      ctr: r.ctr?.toString() || '',
      cpc: r.cpc?.toString() || '',
      roas: r.roas?.toString() || '',
    }));

    const dir = join(process.cwd(), 'exports');
    await mkdir(dir, { recursive: true });
    const fileDate = targetDate.toISOString().split('T')[0];
    const fileName = `meta-daily-${fileDate}.csv`;
    const filePath = join(dir, fileName);

    const csv = rowsToCsv(header, rows);
    await writeFile(filePath, csv, 'utf-8');

    for (const r of reports) {
      await prisma.metaAdReport.update({
        where: { id: r.id },
        data: { filePath },
      });
    }

    let emailed = false;
    if (adminEmail && rows.length > 0) {
      const result = await this.emailService.sendMail(
        adminEmail,
        `Meta 广告日报 ${fileDate}`,
        `附件为 ${fileDate} 的 Meta 广告日报，共 ${rows.length} 个账户。`,
        [{ filename: fileName, path: filePath }]
      );
      emailed = result.sent;
    }

    logger.info('Meta daily report generated', { filePath, recordCount: rows.length, emailed });
    return { filePath, recordCount: rows.length, emailed };
  }
}
