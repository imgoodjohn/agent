import prisma from '../config/database';
import { logger } from '../utils/logger';
import { WhatsAppSenderService } from './whatsappSender.service';
import { messageVariableService } from './messageVariable.service';

export function isWorkflowEnabled(): boolean {
  return process.env.WORKFLOW_ENABLED !== 'false';
}

export interface WorkflowAction {
  type: string;
  payload: Record<string, any>;
}

export interface WorkflowCondition {
  all?: WorkflowCondition[];
  any?: WorkflowCondition[];
  field?: string;
  operator?: 'eq' | 'ne' | 'contains' | 'gt' | 'lt' | 'in' | 'not_in' | 'has_tag' | 'not_has_tag';
  value?: any;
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

  async trigger(triggerName: string, context: { customerId: string; orderId?: string; status?: string; conversationId?: string }) {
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
    rule: { id: string; name: string; trigger: string; action: string; payload: any; condition?: any; actions?: any; delayMinutes: number },
    context: { customerId: string; orderId?: string; status?: string; conversationId?: string }
  ): Promise<void> {
    const execution = await prisma.workflowExecution.create({
      data: {
        ruleId: rule.id,
        ruleName: rule.name,
        trigger: rule.trigger,
        customerId: context.customerId,
        context: context as any,
        status: 'pending',
      },
    });

    try {
      const conditionPassed = await this.evaluateCondition(rule.condition, context);
      if (!conditionPassed) {
        await prisma.workflowExecution.update({
          where: { id: execution.id },
          data: { status: 'success', actions: [{ skipped: true, reason: 'condition_not_met' }], completedAt: new Date() },
        });
        return;
      }

      const actions = this.normalizeActions(rule);
      const actionResults: any[] = [];

      for (const action of actions) {
        const result = await this.executeAction(action, context, rule.delayMinutes);
        actionResults.push({ type: action.type, success: result.success, result: result.data, error: result.error });
      }

      await prisma.workflowExecution.update({
        where: { id: execution.id },
        data: { status: 'success', actions: actionResults as any, completedAt: new Date() },
      });
    } catch (error: any) {
      logger.error('Workflow rule execution failed', { ruleId: rule.id, error: error.message });
      await prisma.workflowExecution.update({
        where: { id: execution.id },
        data: { status: 'failed', error: error.message, completedAt: new Date() },
      });
    }
  }

  private normalizeActions(rule: any): WorkflowAction[] {
    if (Array.isArray(rule.actions) && rule.actions.length > 0) {
      return rule.actions as WorkflowAction[];
    }
    if (rule.action) {
      return [{ type: rule.action, payload: rule.payload || {} }];
    }
    return [];
  }

  private async evaluateCondition(condition: any, context: { customerId: string; orderId?: string; status?: string }): Promise<boolean> {
    if (!condition) return true;

    if (condition.all && Array.isArray(condition.all)) {
      for (const c of condition.all) {
        if (!(await this.evaluateCondition(c, context))) return false;
      }
      return true;
    }

    if (condition.any && Array.isArray(condition.any)) {
      for (const c of condition.any) {
        if (await this.evaluateCondition(c, context)) return true;
      }
      return false;
    }

    if (condition.field && condition.operator) {
      const actualValue = await this.resolveField(condition.field, context);
      return this.compare(actualValue, condition.operator, condition.value);
    }

    return true;
  }

  private async resolveField(field: string, context: { customerId: string; orderId?: string; status?: string }): Promise<any> {
    if (field.startsWith('customer.')) {
      const customer = await prisma.customer.findUnique({
        where: { id: context.customerId },
      });
      if (!customer) return undefined;
      if (field === 'customer.tags') return customer.tags;
      if (field === 'customer.name') return customer.name;
      if (field === 'customer.phoneNumber') return customer.phoneNumber;
      return (customer as any)[field.replace('customer.', '')];
    }

    if (field.startsWith('order.')) {
      if (!context.orderId) return undefined;
      const order = await prisma.order.findUnique({ where: { id: context.orderId } });
      if (!order) return undefined;
      const key = field.replace('order.', '');
      return (order as any)[key];
    }

    if (field.startsWith('context.')) {
      return (context as any)[field.replace('context.', '')];
    }

    return field;
  }

  private compare(actual: any, operator: string, expected: any): boolean {
    switch (operator) {
      case 'eq':
        return actual == expected;
      case 'ne':
        return actual != expected;
      case 'gt':
        return Number(actual) > Number(expected);
      case 'lt':
        return Number(actual) < Number(expected);
      case 'contains':
        return typeof actual === 'string' && actual.includes(String(expected));
      case 'in':
        return Array.isArray(actual) ? actual.includes(expected) : actual == expected;
      case 'not_in':
        return Array.isArray(actual) ? !actual.includes(expected) : actual != expected;
      case 'has_tag':
        return Array.isArray(actual) && actual.includes(expected);
      case 'not_has_tag':
        return Array.isArray(actual) && !actual.includes(expected);
      default:
        return false;
    }
  }

  private async executeAction(
    action: WorkflowAction,
    context: { customerId: string; orderId?: string; status?: string; conversationId?: string },
    delayMinutes: number
  ): Promise<{ success: boolean; data?: any; error?: string }> {
    try {
      const payload = action.payload || {};

      switch (action.type) {
        case 'send_message': {
          if (payload.message || payload.templateName) {
            let templateParams = payload.templateParams;
            if (typeof templateParams === 'string') {
              try { templateParams = JSON.parse(templateParams); } catch { templateParams = [templateParams]; }
            }
            const scheduledAt = new Date(Date.now() + delayMinutes * 60 * 1000);
            await prisma.scheduledMessage.create({
              data: {
                customerId: context.customerId,
                content: payload.message || '',
                templateName: payload.templateName || null,
                templateParams: templateParams || undefined,
                context: { ...context, actionType: 'send_message' } as any,
                scheduledAt,
              },
            });
            return { success: true, data: { scheduled: true } };
          }
          return { success: false, error: 'Missing message or templateName' };
        }

        case 'add_tag': {
          const tag = payload.tag || '';
          if (!tag) return { success: false, error: 'Missing tag' };
          const resolvedTag = await messageVariableService.resolveVariables(tag, context);
          const customer = await prisma.customer.findUnique({ where: { id: context.customerId } });
          if (customer && !customer.tags.includes(resolvedTag)) {
            await prisma.customer.update({
              where: { id: context.customerId },
              data: { tags: { push: resolvedTag } },
            });
          }
          return { success: true, data: { tag: resolvedTag } };
        }

        case 'assign_to_user': {
          const { mode, userId } = payload;
          const targetUserId = await this.resolveAssignee(mode, userId);
          if (!targetUserId) return { success: false, error: 'No available user to assign' };

          const conversation = await this.findOrCreateConversation(context.customerId, context.conversationId);
          await prisma.conversation.update({
            where: { id: conversation.id },
            data: { assignedTo: targetUserId, status: 'processing' },
          });

          const user = await prisma.user.findUnique({ where: { id: targetUserId } });
          return { success: true, data: { assignedTo: targetUserId, userName: user?.name || user?.email } };
        }

        case 'update_status': {
          const status = payload.status;
          if (!status) return { success: false, error: 'Missing status' };
          const conversation = await this.findOrCreateConversation(context.customerId, context.conversationId);
          await prisma.conversation.update({
            where: { id: conversation.id },
            data: { status },
          });
          return { success: true, data: { status } };
        }

        case 'notify_webhook': {
          const url = payload.url;
          if (!url) return { success: false, error: 'Missing webhook url' };
          const body = JSON.stringify({ ...context, rule: payload.body });
          const response = await fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
          return { success: response.ok, data: { status: response.status } };
        }

        default:
          return { success: false, error: `Unknown action type: ${action.type}` };
      }
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }

  private async findOrCreateConversation(customerId: string, conversationId?: string) {
    if (conversationId) {
      const existing = await prisma.conversation.findUnique({ where: { id: conversationId } });
      if (existing) return existing;
    }
    const existing = await prisma.conversation.findFirst({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
    });
    if (existing) return existing;
    return prisma.conversation.create({
      data: { customerId, messages: [], status: 'unread' },
    });
  }

  private async resolveAssignee(mode: string, specificUserId: string | undefined): Promise<string | null> {
    if (mode === 'specific' && specificUserId) {
      const user = await prisma.user.findUnique({ where: { id: specificUserId, isActive: true } });
      return user ? user.id : null;
    }

    const users = await prisma.user.findMany({
      where: { isActive: true, role: { in: ['admin', 'agent'] } },
      orderBy: { createdAt: 'asc' },
    });

    if (users.length === 0) return null;

    if (mode === 'round_robin') {
      const lastAssigned = await prisma.conversation.findFirst({
        where: { assignedTo: { in: users.map((u) => u.id) } },
        orderBy: { updatedAt: 'desc' },
        select: { assignedTo: true },
      });
      const lastIndex = users.findIndex((u) => u.id === lastAssigned?.assignedTo);
      const startIndex = lastIndex >= 0 ? (lastIndex + 1) % users.length : 0;
      return users[startIndex].id;
    }

    if (mode === 'least_assigned') {
      const counts = await prisma.conversation.groupBy({
        by: ['assignedTo'],
        where: { assignedTo: { in: users.map((u) => u.id) }, status: { not: 'closed' } },
        _count: true,
      });
      const countMap = new Map<string, number>();
      for (const c of counts) {
        if (c.assignedTo) countMap.set(c.assignedTo, c._count);
      }
      let minUser = users[0];
      let minCount = countMap.get(minUser.id) ?? 0;
      for (const user of users) {
        const c = countMap.get(user.id) ?? 0;
        if (c < minCount) {
          minCount = c;
          minUser = user;
        }
      }
      return minUser.id;
    }

    return users[0]?.id || null;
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
