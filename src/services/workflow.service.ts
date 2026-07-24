import prisma from '../config/database';
import { logger } from '../utils/logger';
import { WhatsAppSenderService } from './whatsappSender.service';
import { messageVariableService } from './messageVariable.service';

export function isWorkflowEnabled(): boolean {
  return process.env.WORKFLOW_ENABLED !== 'false';
}

export class WorkflowService {
  private sender = new WhatsAppSenderService();

  async triggerRuleById(ruleId: string, customerId: string): Promise<void> {
    if (!isWorkflowEnabled()) {
      logger.debug('Workflow triggers are disabled');
      return;
    }

    const rule = await prisma.workflowRule.findUnique({ where: { id: ruleId } });
    if (!rule || !rule.isActive) {
      throw new Error('Rule not found or inactive');
    }

    await this.executeRule(rule, { customerId });
  }

  async trigger(triggerName: string, context: { customerId: string; orderId?: string; status?: string }) {
    if (!isWorkflowEnabled()) {
      logger.debug('Workflow triggers are disabled');
      return;
    }

    const rules = await prisma.workflowRule.findMany({
      where: { trigger: triggerName, isActive: true },
    });

    for (const rule of rules) {
      try {
        await this.executeRule(rule, context);
      } catch (error: any) {
        logger.error('Workflow trigger failed', { ruleId: rule.id, error: error.message });
      }
    }
  }

  private async executeRule(
    rule: { id: string; action: string; payload: any; delayMinutes: number },
    context: { customerId: string; orderId?: string; status?: string }
  ): Promise<void> {
    if (rule.action === 'send_message') {
      const payload = rule.payload as { message?: string; templateName?: string; templateParams?: any[] };
      if (payload.message || payload.templateName) {
        const scheduledAt = new Date(Date.now() + rule.delayMinutes * 60 * 1000);
        await prisma.scheduledMessage.create({
          data: {
            customerId: context.customerId,
            content: payload.message || '',
            templateName: payload.templateName || null,
            templateParams: payload.templateParams || undefined,
            context: { ...context, ruleId: rule.id } as any,
            scheduledAt,
          },
        });
      }
    } else if (rule.action === 'add_tag') {
      const payload = rule.payload as { tag?: string };
      if (payload.tag) {
        const resolvedTag = await messageVariableService.resolveVariables(payload.tag, context);
        const customer = await prisma.customer.findUnique({
          where: { id: context.customerId },
        });
        if (customer && !customer.tags.includes(resolvedTag)) {
          await prisma.customer.update({
            where: { id: context.customerId },
            data: { tags: { push: resolvedTag } },
          });
        }
      }
    }
  }

  async runScheduledMessages(): Promise<number> {
    if (!isWorkflowEnabled()) {
      logger.debug('Workflow scheduled messages are disabled');
      return 0;
    }

    const pending = await prisma.scheduledMessage.findMany({
      where: { sent: false, scheduledAt: { lte: new Date() } },
      include: { customer: { select: { phoneNumber: true } } },
    });

    for (const msg of pending) {
      try {
        const context = (msg.context as { customerId?: string; orderId?: string; status?: string }) || { customerId: msg.customerId };

        if (msg.templateName) {
          const rawParams = (msg.templateParams as any[] | null) || [];
          const params = await messageVariableService.resolveTemplateParams(rawParams, context);
          await this.sender.sendTemplate(msg.customer.phoneNumber, msg.templateName, 'zh_CN', params);
        } else {
          const content = await messageVariableService.resolveVariables(msg.content, context);
          await this.sender.sendText(msg.customer.phoneNumber, content);
        }

        await prisma.scheduledMessage.update({
          where: { id: msg.id },
          data: { sent: true, sentAt: new Date() },
        });
        logger.info('Scheduled message sent', { messageId: msg.id, customerId: msg.customerId });
      } catch (error: any) {
        logger.error('Send scheduled message failed', { messageId: msg.id, error: error.message });
      }
    }

    return pending.length;
  }
}
