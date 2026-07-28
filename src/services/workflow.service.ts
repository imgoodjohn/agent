import prisma from '../config/database';
import { logger } from '../utils/logger';
import { WhatsAppSenderService } from './whatsappSender.service';
import { messageVariableService } from './messageVariable.service';
import { getWebSocketService } from './websocket.service';
import { tagService } from './tag.service';

const INTERNAL_TAG_PREFIXES = ['intent:', '意向：', 'sku:', 'sku：', 'phone:', '电话：', 'time:', '时间：'];

function isInternalTag(tag: string): boolean {
  return INTERNAL_TAG_PREFIXES.some((p) => tag.toLowerCase().startsWith(p.toLowerCase()));
}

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

  async executeRule(
    rule: { id: string; name: string; trigger: string; action: string; payload: any; condition?: any; actions?: any; delayMinutes: number },
    context: { customerId: string; orderId?: string; status?: string; conversationId?: string },
    startIndex = 0,
    existingExecutionId?: string
  ): Promise<string | undefined> {
    const execution = existingExecutionId
      ? await prisma.workflowExecution.findUnique({ where: { id: existingExecutionId } })
      : await prisma.workflowExecution.create({
          data: {
            ruleId: rule.id,
            ruleName: rule.name,
            trigger: rule.trigger,
            customerId: context.customerId,
            context: context as any,
            status: 'pending',
          },
        });

    if (!execution) return undefined;

    try {
      // Top-level delay is only applied at the start of the rule
      if (startIndex === 0 && rule.delayMinutes > 0 && !existingExecutionId) {
        await prisma.scheduledMessage.create({
          data: {
            customerId: context.customerId,
            content: '',
            type: 'workflow',
            ruleId: rule.id,
            actionIndex: 0,
            context: { ...context, executionId: execution.id } as any,
            scheduledAt: new Date(Date.now() + rule.delayMinutes * 60 * 1000),
          },
        });
        await prisma.workflowExecution.update({
          where: { id: execution.id },
          data: { status: 'waiting', actions: [{ type: 'wait', scheduled: rule.delayMinutes }] as any },
        });
        return execution.id;
      }

      const conditionPassed = await this.evaluateCondition(rule.condition, context);
      if (!conditionPassed) {
        await prisma.workflowExecution.update({
          where: { id: execution.id },
          data: { status: 'success', actions: [{ skipped: true, reason: 'condition_not_met' }], completedAt: new Date() },
        });
        return execution.id;
      }

      const actions = this.normalizeActions(rule);
      const result = await this.runActions(actions, startIndex, context, rule, execution.id);

      await prisma.workflowExecution.update({
        where: { id: execution.id },
        data: { status: result.status, actions: result.results as any, completedAt: new Date() },
      });

      return execution.id;
    } catch (error: any) {
      logger.error('Workflow rule execution failed', { ruleId: rule.id, error: error.message });
      await prisma.workflowExecution.update({
        where: { id: execution.id },
        data: { status: 'failed', error: error.message, completedAt: new Date() },
      });
      return execution.id;
    }
  }

  async continueRuleExecution(ruleId: string, customerId: string, context: any, actionIndex: number, executionId?: string) {
    const rule = await prisma.workflowRule.findUnique({ where: { id: ruleId } });
    if (!rule || !rule.isActive) {
      logger.warn('Workflow continuation skipped: rule not found or inactive', { ruleId });
      return;
    }
    await this.executeRule(rule, { ...context, customerId }, actionIndex, executionId);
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

  private async runActions(
    actions: WorkflowAction[],
    startIndex: number,
    context: { customerId: string; orderId?: string; status?: string; conversationId?: string },
    rule: { id: string; name: string; trigger: string; delayMinutes: number },
    executionId: string
  ): Promise<{ status: 'success' | 'waiting' | 'failed'; results: any[] }> {
    const actionResults: any[] = [];

    for (let i = startIndex; i < actions.length; i++) {
      const action = actions[i];
      const previousResults = actionResults;

      if (action.type === 'wait') {
        const minutes = Number(action.payload?.minutes || action.payload?.delayMinutes || 0);
        if (minutes > 0) {
          await prisma.scheduledMessage.create({
            data: {
              customerId: context.customerId,
              content: '',
              type: 'workflow',
              ruleId: rule.id,
              actionIndex: i + 1,
              context: { ...context, executionId } as any,
              scheduledAt: new Date(Date.now() + minutes * 60 * 1000),
            },
          });
          actionResults.push({ type: 'wait', minutes, status: 'scheduled' });
          return { status: 'waiting', results: actionResults };
        }
        actionResults.push({ type: 'wait', minutes: 0, status: 'skipped' });
        continue;
      }

      if (action.type === 'parallel') {
        let branches: any = action.payload?.branches || [];
        if (typeof branches === 'string') {
          try { branches = JSON.parse(branches); } catch { branches = []; }
        }
        if (!Array.isArray(branches)) branches = [];
        const branchResults = await Promise.all(
          branches.map((branch: any, idx: number) =>
            Array.isArray(branch)
              ? this.runActions(branch as WorkflowAction[], 0, context, rule, executionId).then((r) => ({ branch: idx, ...r })).catch((e: any) => ({ branch: idx, status: 'failed', error: e.message, results: [] }))
              : Promise.resolve({ branch: idx, status: 'skipped', error: 'Invalid branch', results: [] })
          )
        );
        actionResults.push({ type: 'parallel', success: branchResults.every((b: any) => b.status === 'success'), branches: branchResults });
        continue;
      }

      const result = await this.executeSingleAction(action, context, previousResults);
      actionResults.push({ type: action.type, success: result.success, result: result.data, error: result.error });

      if (!result.success && action.payload?.stopOnError) {
        return { status: 'failed', results: actionResults };
      }
    }

    return { status: 'success', results: actionResults };
  }

  private async executeSingleAction(
    action: WorkflowAction,
    context: { customerId: string; orderId?: string; status?: string; conversationId?: string },
    previousResults: any[]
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
            const message = payload.message ? await messageVariableService.resolveVariables(payload.message, context) : '';
            const params = templateParams ? await messageVariableService.resolveTemplateParams(templateParams, context) : undefined;

            await prisma.scheduledMessage.create({
              data: {
                customerId: context.customerId,
                content: message,
                templateName: payload.templateName || null,
                templateParams: params || undefined,
                context: { ...context, actionType: 'send_message' } as any,
                scheduledAt: new Date(),
              },
            });
            return { success: true, data: { scheduled: true, message } };
          }
          return { success: false, error: 'Missing message or templateName' };
        }

        case 'add_tag': {
          const tag = payload.tag || '';
          if (!tag) return { success: false, error: 'Missing tag' };
          const resolvedTag = await messageVariableService.resolveVariables(tag, context);
          if (isInternalTag(resolvedTag)) {
            return { success: false, error: 'Internal system tags (intent:/sku:/phone:/time:) cannot be added via workflow' };
          }
          const tagIds = await tagService.ensureTags([resolvedTag]);
          const tagId = tagIds[0];
          const customer = await prisma.customer.findUnique({ where: { id: context.customerId } });
          if (customer && Array.isArray(customer.tags) && !customer.tags.includes(tagId)) {
            await prisma.customer.update({
              where: { id: context.customerId },
              data: { tags: { push: tagId } },
            });
          }
          return { success: true, data: { tag: tagId } };
        }

        case 'remove_tag': {
          const tag = payload.tag || '';
          if (!tag) return { success: false, error: 'Missing tag' };
          const resolvedTag = await messageVariableService.resolveVariables(tag, context);
          if (isInternalTag(resolvedTag)) {
            return { success: false, error: 'Internal system tags (intent:/sku:/phone:/time:) cannot be removed via workflow' };
          }
          const tagId = await tagService.resolveTagId(resolvedTag);
          const resolvedTagId = tagId || resolvedTag;
          const customer = await prisma.customer.findUnique({ where: { id: context.customerId } });
          if (customer && Array.isArray(customer.tags) && customer.tags.includes(resolvedTagId)) {
            await prisma.customer.update({
              where: { id: context.customerId },
              data: { tags: customer.tags.filter((t) => t !== resolvedTagId) },
            });
          }
          return { success: true, data: { removed: resolvedTagId } };
        }

        case 'set_customer_field': {
          const field = payload.field;
          const value = payload.value;
          if (!field) return { success: false, error: 'Missing field' };
          const allowedFields = ['name', 'email', 'notes'];
          if (!allowedFields.includes(field)) return { success: false, error: `Field ${field} not allowed` };
          const resolvedValue = typeof value === 'string' ? await messageVariableService.resolveVariables(value, context) : value;
          await prisma.customer.update({
            where: { id: context.customerId },
            data: { [field]: resolvedValue },
          });
          return { success: true, data: { field, value: resolvedValue } };
        }

        case 'request_takeover': {
          const conversation = await this.findOrCreateConversation(context.customerId, context.conversationId);
          const prevContext = (conversation.context as any) || {};
          const updated = await prisma.conversation.update({
            where: { id: conversation.id },
            data: {
              status: 'unread',
              assignedTo: null,
              context: { ...prevContext, aiHandling: false, requiresHuman: true, reason: payload.reason || 'workflow_request' },
            },
            include: { customer: { select: { phoneNumber: true, name: true } } },
          });
          const wsService = getWebSocketService();
          if (wsService) {
            wsService.broadcastToAllAgents('conversation:needsHuman', {
              conversation: updated,
              conversationId: updated.id,
              customerId: context.customerId,
              customerPhone: updated.customer?.phoneNumber,
              customerName: updated.customer?.name,
              reason: payload.reason || 'workflow_request',
            });
            wsService.broadcastConversationUpdate(updated.id, {
              status: 'unread',
              assignedTo: null,
              aiHandling: false,
              requiresHuman: true,
              reason: payload.reason || 'workflow_request',
            });
          }
          return { success: true, data: { broadcast: true, conversationId: updated.id } };
        }

        case 'assign_to_user': {
          const userId = payload.userId;
          const conversation = await this.findOrCreateConversation(context.customerId, context.conversationId);
          const prevContext = (conversation.context as any) || {};
          if (userId) {
            const user = await prisma.user.findUnique({ where: { id: userId }, select: { isActive: true } });
            if (!user || !user.isActive) return { success: false, error: 'User not found or inactive' };
            const updated = await prisma.conversation.updateMany({
              where: { id: conversation.id, OR: [{ assignedTo: null }, { assignedTo: userId }] },
              data: { status: 'unread', assignedTo: userId, context: { ...prevContext, aiHandling: false, requiresHuman: false, reason: payload.reason || 'workflow_assign' } },
            });
            if (updated.count === 0) {
              return { success: false, error: 'Conversation already assigned to another agent' };
            }
            const updatedConversation = await prisma.conversation.findUnique({
              where: { id: conversation.id },
              include: { customer: { select: { phoneNumber: true, name: true } } },
            });
            const wsService = getWebSocketService();
            if (wsService) {
              wsService.sendToUser(userId, 'conversation:assigned', {
                conversationId: conversation.id,
                customerId: context.customerId,
                assignedBy: 'workflow',
              });
              wsService.broadcastConversationUpdate(conversation.id, {
                status: updatedConversation?.status || 'unread',
                assignedTo: userId,
                aiHandling: false,
                requiresHuman: false,
                reason: payload.reason || 'workflow_assign',
              });
            }
            await prisma.takeoverLog.create({
              data: { conversationId: conversation.id, userId, reason: payload.reason || 'workflow_assign' },
            });
            await prisma.user.update({ where: { id: userId }, data: { takeoverCount: { increment: 1 } } });
            return { success: true, data: { assignedTo: userId } };
          }
          // Fallback to broadcast when no userId
          const customer = await prisma.customer.findUnique({ where: { id: context.customerId } });
          const wsService = getWebSocketService();
          if (wsService) {
            wsService.broadcastToAllAgents('conversation:needsHuman', {
              conversationId: conversation.id,
              customerId: context.customerId,
              customerPhone: customer?.phoneNumber,
              customerName: customer?.name,
              reason: payload.reason || 'workflow_request',
            });
          }
          return { success: true, data: { broadcast: true, conversationId: conversation.id } };
        }

        case 'set_priority': {
          const priority = Number(payload.priority);
          if (Number.isNaN(priority) || priority < 0 || priority > 5) return { success: false, error: 'Invalid priority, must be 0-5' };
          const conversation = await this.findOrCreateConversation(context.customerId, context.conversationId);
          const updated = await prisma.conversation.update({
            where: { id: conversation.id },
            data: { priority },
          });
          const wsService = getWebSocketService();
          if (wsService) {
            wsService.broadcastConversationUpdate(updated.id, { priority });
          }
          return { success: true, data: { priority } };
        }

        case 'update_status': {
          const status = payload.status;
          if (!status || !['unread', 'read', 'processing'].includes(status)) {
            return { success: false, error: 'Invalid status, allowed: unread, read, processing' };
          }
          const conversation = await this.findOrCreateConversation(context.customerId, context.conversationId);
          const updated = await prisma.conversation.update({
            where: { id: conversation.id },
            data: { status },
          });
          const wsService = getWebSocketService();
          if (wsService) {
            wsService.broadcastConversationUpdate(updated.id, { status });
          }
          return { success: true, data: { status } };
        }

        case 'notify_webhook': {
          const url = payload.url;
          if (!url) return { success: false, error: 'Missing webhook url' };
          const body = JSON.stringify({ ...context, rule: payload.body, previousResults });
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
    const actualStr = this.valueToString(actual);
    const expectedStr = this.valueToString(expected);

    switch (operator) {
      case 'eq':
        return actualStr === expectedStr;
      case 'ne':
        return actualStr !== expectedStr;
      case 'gt':
        return this.toNumber(actual) > this.toNumber(expected);
      case 'lt':
        return this.toNumber(actual) < this.toNumber(expected);
      case 'contains':
        if (typeof actual === 'string') return actual.includes(expectedStr);
        if (Array.isArray(actual)) return actual.some((v) => this.valueToString(v).includes(expectedStr));
        return actualStr.includes(expectedStr);
      case 'in': {
        const list = this.parseList(expected);
        if (Array.isArray(actual)) return actual.some((v) => list.includes(this.valueToString(v)));
        return list.includes(actualStr);
      }
      case 'not_in': {
        const list = this.parseList(expected);
        if (Array.isArray(actual)) return !actual.some((v) => list.includes(this.valueToString(v)));
        return !list.includes(actualStr);
      }
      case 'has_tag': {
        const tags = this.parseList(expected);
        if (!Array.isArray(actual)) return false;
        const actualSet = new Set(actual.map((v) => this.valueToString(v)));
        return tags.every((t) => actualSet.has(t));
      }
      case 'not_has_tag': {
        const tags = this.parseList(expected);
        if (!Array.isArray(actual)) return false;
        const actualSet = new Set(actual.map((v) => this.valueToString(v)));
        return !tags.some((t) => actualSet.has(t));
      }
      default:
        return false;
    }
  }

  private valueToString(value: any): string {
    if (value === undefined || value === null) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'bigint') return String(value);
    if (typeof value.toString === 'function') return value.toString();
    return String(value);
  }

  private toNumber(value: any): number {
    if (value === undefined || value === null) return NaN;
    if (typeof value === 'number') return value;
    if (typeof value.toNumber === 'function') return value.toNumber();
    const parsed = Number(this.valueToString(value));
    return Number.isNaN(parsed) ? NaN : parsed;
  }

  private parseList(value: any): string[] {
    if (Array.isArray(value)) return value.map((v) => this.valueToString(v));
    const str = this.valueToString(value);
    if (!str) return [];
    return str.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  }

  private async findOrCreateConversation(customerId: string, conversationId?: string) {
    if (conversationId) {
      const existing = await prisma.conversation.findUnique({ where: { id: conversationId } });
      if (existing) return existing;
    }
    const existing = await prisma.conversation.findFirst({
      where: { customerId },
      orderBy: { lastMessageAt: 'desc' },
    });
    if (existing) return existing;
    return prisma.conversation.create({
      data: { customerId, messages: [], status: 'unread' },
    });
  }

  private async appendScheduledMessageToConversation(
    customerId: string,
    content: string,
    metadata: any
  ): Promise<void> {
    try {
      const conversation = await prisma.conversation.findFirst({
        where: { customerId },
        orderBy: { lastMessageAt: 'desc' },
      });
      if (!conversation) return;

      const messages = (conversation.messages as any[]) || [];
      const context = (conversation.context as any) || {};
      messages.push({
        id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        from: 'ai',
        type: 'text',
        content,
        contentZh: content,
        language: context.language || 'auto',
        timestamp: new Date().toISOString(),
        read: false,
        metadata,
      });

      const updated = await prisma.conversation.update({
        where: { id: conversation.id },
        data: { messages: messages as any, lastMessageAt: new Date() },
        include: { customer: { select: { phoneNumber: true, name: true } } },
      });

      const wsService = getWebSocketService();
      if (wsService) {
        wsService.broadcastConversationUpdate(updated.id, { messages: updated.messages, lastMessageAt: updated.lastMessageAt });
      }
    } catch (error: any) {
      logger.error('Append scheduled message to conversation failed', { customerId, error: error.message });
    }
  }

  async runScheduledMessages(): Promise<number> {
    if (!isWorkflowEnabled()) {
      logger.debug('Workflow scheduled messages are disabled');
      return 0;
    }

    let total = 0;
    let iterations = 0;
    const maxIterations = 10;
    let pending: any[] = [];

    do {
      pending = await prisma.scheduledMessage.findMany({
        where: { sent: false, scheduledAt: { lte: new Date() } },
        include: { customer: { select: { phoneNumber: true } } },
        orderBy: { scheduledAt: 'asc' },
      });

      if (pending.length === 0) break;

      for (const msg of pending) {
        try {
          if (msg.type === 'workflow' && msg.ruleId) {
            const context = (msg.context as { customerId?: string; orderId?: string; status?: string; conversationId?: string; executionId?: string }) || { customerId: msg.customerId };
            await this.continueRuleExecution(msg.ruleId, msg.customerId, context, msg.actionIndex || 0, context.executionId);
            await prisma.scheduledMessage.update({
              where: { id: msg.id },
              data: { sent: true, sentAt: new Date() },
            });
            continue;
          }

          const context = (msg.context as { customerId?: string; orderId?: string; status?: string }) || { customerId: msg.customerId };

          if (msg.templateName) {
            const rawParams = (msg.templateParams as any[] | null) || [];
            const params = await messageVariableService.resolveTemplateParams(rawParams, context);
            const sendResult = await this.sender.sendTemplate(msg.customer.phoneNumber, msg.templateName, undefined, params);
            if (!sendResult.sent && !sendResult.testMode) {
              const prevContext = (msg.context as any) || {};
              await prisma.scheduledMessage.update({
                where: { id: msg.id },
                data: {
                  sent: true,
                  sentAt: new Date(),
                  context: { ...prevContext, sendError: sendResult.reason || 'send_failed', sendErrorAt: new Date().toISOString() },
                },
              });
              logger.warn('Scheduled template message failed', { messageId: msg.id, customerId: msg.customerId, reason: sendResult.reason });
              continue;
            }
            await this.appendScheduledMessageToConversation(
              msg.customerId,
              msg.content || `[Template: ${msg.templateName}]`,
              { scheduled: true, templateName: msg.templateName, ruleId: msg.ruleId }
            );
          } else {
            const content = await messageVariableService.resolveVariables(msg.content, context);
            const sendResult = await this.sender.sendText(msg.customer.phoneNumber, content);
            if (!sendResult.sent && !sendResult.testMode) {
              const prevContext = (msg.context as any) || {};
              await prisma.scheduledMessage.update({
                where: { id: msg.id },
                data: {
                  sent: true,
                  sentAt: new Date(),
                  context: { ...prevContext, sendError: sendResult.reason || 'send_failed', sendErrorAt: new Date().toISOString() },
                },
              });
              logger.warn('Scheduled free-form message failed', { messageId: msg.id, customerId: msg.customerId, reason: sendResult.reason });
              continue;
            }
            await this.appendScheduledMessageToConversation(
              msg.customerId,
              content,
              { scheduled: true, ruleId: msg.ruleId }
            );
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

      total += pending.length;
      iterations++;
    } while (pending.length > 0 && iterations < maxIterations);

    return total;
  }
}

/**
 * 系统启动时种入默认工作流规则（幂等，已存在则跳过）。
 * 规则默认 isActive=true，立即生效。
 * welcomeTemplateName 可在工作流编辑器中改为实际审核通过的模板名称。
 */
export async function seedDefaultWorkflows(): Promise<void> {
  const DEFAULT_RULES = [
    {
      name: '新客户欢迎模板消息',
      trigger: 'customer_created',
      action: 'send_message',
      payload: {
        templateName: 'hello_world',
      },
      delayMinutes: 0,
      isActive: true,
    },
    {
      name: '新客户 24 小时跟进',
      trigger: 'customer_created',
      action: 'send_message',
      payload: {
        templateName: 'hello_world',
      },
      delayMinutes: 1440,
      isActive: true,
    },
    {
      name: '新客户打标签',
      trigger: 'customer_created',
      action: 'add_tag',
      payload: { tag: 'new_customer' },
      delayMinutes: 0,
      isActive: true,
    },
  ];

  for (const rule of DEFAULT_RULES) {
    const existing = await prisma.workflowRule.findFirst({
      where: { trigger: rule.trigger, name: rule.name },
    });
    if (!existing) {
      await prisma.workflowRule.create({ data: rule as any });
      logger.info('Seeded default workflow rule', { name: rule.name, trigger: rule.trigger });
    } else if (!existing.isActive) {
      // 已存在但未激活的默认规则，重新激活（允许管理员手动关闭后不再强制开启）
      await prisma.workflowRule.update({
        where: { id: existing.id },
        data: { isActive: true },
      });
      logger.info('Re-activated default workflow rule', { name: rule.name, id: existing.id });
    }
  }
}
