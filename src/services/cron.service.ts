import { schedule, ScheduledTask, validate } from 'node-cron';
import { MetaAdService } from './metaAd.service';
import { WorkflowService } from './workflow.service';
import { FollowUpService } from './followUp.service';
import { ExportService, DateRange } from './export.service';
import { ReportService } from './report.service';
import { BackupService } from './backup.service';
import { CronConfigService } from './cronConfig.service';
import { getWhatsAppHealthService } from './whatsappHealth.service';
import { logger } from '../utils/logger';

function adminEmail(): string {
  return process.env.ADMIN_EMAIL || 'admin@example.com';
}

export class CronService {
  private tasks: ScheduledTask[] = [];
  private metaAdService = new MetaAdService();
  private workflowService = new WorkflowService();
  private followUpService = new FollowUpService();
  private exportService = new ExportService();
  private reportService = new ReportService();
  private backupService = new BackupService();
  private cronConfigService = new CronConfigService();

  async start() {
    await this.cronConfigService.ensureDefaults();
    await this.reload();
  }

  stop() {
    this.tasks.forEach((task) => task.stop());
    this.tasks = [];
  }

  async reload() {
    this.stop();
    const configs = await this.cronConfigService.list();
    for (const cfg of configs) {
      if (!cfg.enabled) continue;
      if (!validate(cfg.schedule)) {
        logger.error('Invalid cron schedule, skipping', { name: cfg.name, schedule: cfg.schedule });
        continue;
      }
      const task = this.buildTask(cfg.name, cfg.schedule, cfg.threshold as any || {});
      if (task) this.tasks.push(task);
    }
    logger.info('Cron schedules reloaded', { count: this.tasks.length });
  }

  private buildTask(name: string, cron: string, threshold: any): ScheduledTask | null {
    switch (name) {
      case 'meta-sync':
        return schedule(cron, async () => {
          try {
            await this.metaAdService.syncAllAccounts(threshold);
            logger.info('Scheduled Meta ad sync completed');
          } catch (error: any) {
            logger.error('Scheduled Meta ad sync failed', { error: error.message });
          }
        });
      case 'budget-rules':
        return schedule(cron, async () => {
          try {
            await this.metaAdService.applyBudgetRules();
            logger.info('Scheduled budget rules applied');
          } catch (error: any) {
            logger.error('Scheduled budget rules failed', { error: error.message });
          }
        });
      case 'meta-report':
        return schedule(cron, async () => {
          try {
            // Sync last 3 days first so retroactive updates are reflected in the report
            await this.metaAdService.syncAllAccounts();
            const yesterday = new Date();
            yesterday.setDate(yesterday.getDate() - 1);
            await this.reportService.generateDailyMetaReport(yesterday, adminEmail(), 3);
            logger.info('Scheduled Meta daily report generated and emailed');
          } catch (error: any) {
            logger.error('Scheduled Meta daily report failed', { error: error.message });
          }
        });
      case 'lead-export':
        return schedule(cron, async () => {
          try {
            const yesterday = new Date();
            yesterday.setDate(yesterday.getDate() - 1);
            await this.exportService.exportLeads({ startDate: yesterday, endDate: yesterday }, adminEmail());
            logger.info('Daily lead export generated and emailed');
          } catch (error: any) {
            logger.error('Daily lead export failed', { error: error.message });
          }
        });
      case 'backup':
        return schedule(cron, async () => {
          try {
            const retention = parseInt(process.env.BACKUP_RETENTION_DAYS || '7', 10);
            await this.backupService.backupDatabase(retention);
            logger.info('Scheduled database backup completed');
          } catch (error: any) {
            logger.error('Scheduled database backup failed', { error: error.message });
          }
        });
      case 'follow-up':
        return schedule(cron, async () => {
          try {
            await this.followUpService.processAll();
            await this.workflowService.runScheduledMessages();
            logger.info('Scheduled follow-up and workflow messages processed');
          } catch (error: any) {
            logger.error('Scheduled follow-up failed', { error: error.message });
          }
        });
      case 'whatsapp-health':
        return schedule(cron, async () => {
          try {
            await getWhatsAppHealthService().runHealthCheck();
          } catch (error: any) {
            logger.error('WhatsApp health check failed', { error: error.message });
          }
        });
      default:
        logger.warn('Unknown cron config', { name });
        return null;
    }
  }

  async runFollowUps() {
    return this.followUpService.processAll();
  }

  async runScheduledMessages() {
    return this.workflowService.runScheduledMessages();
  }

  async runMetaSync(threshold?: any) {
    return this.metaAdService.syncAllAccounts(threshold);
  }

  async runBudgetRules() {
    return this.metaAdService.applyBudgetRules();
  }

  async runLeadExport(range?: DateRange, email?: string) {
    return this.exportService.exportLeads(range, email || adminEmail());
  }

  async runMetaReport(date?: Date, email?: string, rangeDays = 3) {
    return this.reportService.generateDailyMetaReport(date, email || adminEmail(), rangeDays);
  }

  async runBackup() {
    const retention = parseInt(process.env.BACKUP_RETENTION_DAYS || '7', 10);
    return this.backupService.backupDatabase(retention);
  }
}

let globalCronService: CronService | null = null;

export function getCronService(): CronService {
  if (!globalCronService) {
    globalCronService = new CronService();
  }
  return globalCronService;
}
