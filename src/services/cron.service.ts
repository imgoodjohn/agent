import { schedule, ScheduledTask } from 'node-cron';
import { MetaAdService } from './metaAd.service';
import { WorkflowService } from './workflow.service';
import { FollowUpService } from './followUp.service';
import { ExportService, DateRange } from './export.service';
import { ReportService } from './report.service';
import { BackupService } from './backup.service';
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

  start() {
    // Meta ad sync every hour
    this.tasks.push(
      schedule('0 * * * *', async () => {
        try {
          await this.metaAdService.syncAllAccounts();
          logger.info('Scheduled Meta ad sync completed');
        } catch (error: any) {
          logger.error('Scheduled Meta ad sync failed', { error: error.message });
        }
      })
    );

    // Budget rules every 30 minutes
    this.tasks.push(
      schedule('*/30 * * * *', async () => {
        try {
          await this.metaAdService.applyBudgetRules();
          logger.info('Scheduled budget rules applied');
        } catch (error: any) {
          logger.error('Scheduled budget rules failed', { error: error.message });
        }
      })
    );

    // Meta daily report + CSV email at 01:00
    this.tasks.push(
      schedule('0 1 * * *', async () => {
        try {
          const yesterday = new Date();
          yesterday.setDate(yesterday.getDate() - 1);
          await this.reportService.generateDailyMetaReport(yesterday, adminEmail());
          logger.info('Scheduled Meta daily report generated and emailed');
        } catch (error: any) {
          logger.error('Scheduled Meta daily report failed', { error: error.message });
        }
      })
    );

    // Lead daily export + CSV email at 02:00
    this.tasks.push(
      schedule('0 2 * * *', async () => {
        try {
          const yesterday = new Date();
          yesterday.setDate(yesterday.getDate() - 1);
          await this.exportService.exportLeads({ startDate: yesterday, endDate: yesterday }, adminEmail());
          logger.info('Daily lead export generated and emailed');
        } catch (error: any) {
          logger.error('Daily lead export failed', { error: error.message });
        }
      })
    );

    // Database backup at 03:00
    this.tasks.push(
      schedule('0 3 * * *', async () => {
        try {
          const retention = parseInt(process.env.BACKUP_RETENTION_DAYS || '7', 10);
          await this.backupService.backupDatabase(retention);
          logger.info('Scheduled database backup completed');
        } catch (error: any) {
          logger.error('Scheduled database backup failed', { error: error.message });
        }
      })
    );

    // Follow-up messages every 5 minutes
    this.tasks.push(
      schedule('*/5 * * * *', async () => {
        try {
          await this.followUpService.processAll();
          await this.workflowService.runScheduledMessages();
          logger.info('Scheduled follow-up and workflow messages processed');
        } catch (error: any) {
          logger.error('Scheduled follow-up failed', { error: error.message });
        }
      })
    );
  }

  stop() {
    this.tasks.forEach((task) => task.stop());
    this.tasks = [];
  }

  async runFollowUps() {
    return this.followUpService.processAll();
  }

  async runScheduledMessages() {
    return this.workflowService.runScheduledMessages();
  }

  async runMetaSync() {
    return this.metaAdService.syncAllAccounts();
  }

  async runBudgetRules() {
    return this.metaAdService.applyBudgetRules();
  }

  async runLeadExport(range?: DateRange, email?: string) {
    return this.exportService.exportLeads(range, email || adminEmail());
  }

  async runMetaReport(date?: Date, email?: string) {
    return this.reportService.generateDailyMetaReport(date, email || adminEmail());
  }

  async runBackup() {
    const retention = parseInt(process.env.BACKUP_RETENTION_DAYS || '7', 10);
    return this.backupService.backupDatabase(retention);
  }
}
