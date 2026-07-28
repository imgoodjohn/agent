import prisma from '../config/database';

const DEFAULT_CONFIGS = [
  { name: 'meta-sync', schedule: '0 * * * *', enabled: true, threshold: { mode: 'any', minSpend: 0, minLeads: 0, minConversions: 0 }, description: 'Meta 广告账户数据同步' },
  { name: 'budget-rules', schedule: '*/30 * * * *', enabled: true, threshold: {}, description: '预算调控规则应用' },
  { name: 'meta-report', schedule: '0 1 * * *', enabled: true, threshold: {}, description: 'Meta 日报生成与邮件' },
  { name: 'lead-export', schedule: '0 2 * * *', enabled: true, threshold: {}, description: '线索日报生成与邮件' },
  { name: 'backup', schedule: '0 3 * * *', enabled: true, threshold: {}, description: '数据库自动备份' },
  { name: 'follow-up', schedule: '*/5 * * * *', enabled: true, threshold: {}, description: '跟进消息/工作流延时任务' },
  { name: 'whatsapp-health', schedule: '* * * * *', enabled: true, threshold: {}, description: 'WhatsApp API 健康检测（每分钟）' },
];

export class CronConfigService {
  async ensureDefaults(): Promise<void> {
    for (const cfg of DEFAULT_CONFIGS) {
      await prisma.cronConfig.upsert({
        where: { name: cfg.name },
        create: cfg,
        update: {},
      });
    }
  }

  async list() {
    return prisma.cronConfig.findMany({ orderBy: { name: 'asc' } });
  }

  async getByName(name: string) {
    return prisma.cronConfig.findUnique({ where: { name } });
  }

  async update(id: string, data: Partial<{ schedule: string; enabled: boolean; threshold: any; description: string }>) {
    return prisma.cronConfig.update({ where: { id }, data });
  }
}
