import { schedule, ScheduledTask } from 'node-cron';
import { MetaAdService } from './metaAd.service';
import { WorkflowService } from './workflow.service';
import { FollowUpService } from './followUp.service';
import { ExportService } from './export.service';
import { EmailService } from './email.service';
import { logger } from '../utils/logger';

export class CronService {
  private tasks: ScheduledTask[] = [];
  private metaAdService = new MetaAdService();
  private workflowService = new WorkflowService();
  private followUpService = new FollowUpService();
  private exportService = new ExportService();
  private emailService = new EmailService();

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

    // Daily report and email at 01:00
    this.tasks.push(
      schedule('0 1 * * *', async () => {
        try {
          const accounts = await this.metaAdService.getDailyReport();
          await this.emailService.sendMail(
            process.env.ADMIN_EMAIL || 'admin@example.com',
            'Daily Meta Ads Report',
            `Daily summary:\nSpend: ${accounts.summary.spend}\nLeads: ${accounts.summary.leads}\nImpressions: ${accounts.summary.impressions}`
          );
          logger.info('Daily Meta report sent');
        } catch (error: any) {
          logger.error('Daily Meta report failed', { error: error.message });
        }
      })
    );

    // Lead export at 02:00
    this.tasks.push(
      schedule('0 2 * * *', async () => {
        try {
          await this.exportService.exportLeads(undefined, process.env.ADMIN_EMAIL);
          logger.info('Daily lead export completed');
        } catch (error: any) {
          logger.error('Daily lead export failed', { error: error.message });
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

  async runLeadExport(date?: Date, email?: string) {
    return this.exportService.exportLeads(date, email);
  }
}
