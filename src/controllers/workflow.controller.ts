import { Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { logger } from '../utils/logger';
import { serializeDecimals } from '../utils/serialize';
import { WorkflowService } from '../services/workflow.service';
import { FollowUpService } from '../services/followUp.service';

const ruleSchema = z.object({
  name: z.string().min(1).max(100),
  trigger: z.enum([
    'order_created',
    'order_status_changed',
    'conversation_closed',
    'no_interaction_12h',
    'window_expiring_24h',
    'abandoned',
    'message_received',
    'customer_created',
  ]),
  delayMinutes: z.number().int().min(0).default(0),
  condition: z.record(z.any()).optional(),
  actions: z.array(z.record(z.any())).min(1).optional(),
  action: z.enum(['send_message', 'add_tag', 'remove_tag', 'assign_to_user', 'request_takeover', 'update_status', 'set_priority', 'notify_webhook', 'wait', 'parallel', 'set_customer_field']).optional(),
  payload: z.record(z.any()).optional(),
  layout: z.record(z.any()).optional(),
  isActive: z.boolean().optional().default(true),
});

const updateRuleSchema = ruleSchema.partial();

const triggerSchema = z.object({
  trigger: z.string(),
  customerId: z.string().uuid(),
  orderId: z.string().uuid().optional(),
  conversationId: z.string().uuid().optional(),
  status: z.string().optional(),
});

const triggerRuleSchema = z.object({
  customerId: z.string().uuid(),
  conversationId: z.string().uuid().optional(),
});

const service = new WorkflowService();

export const createRule = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = ruleSchema.parse(req.body);
    const fallbackAction = Array.isArray(data.actions) && data.actions.length > 0 ? data.actions[0] : undefined;
    const rule = await prisma.workflowRule.create({
      data: {
        ...data,
        action: data.action || fallbackAction?.type || 'send_message',
        payload: data.payload || fallbackAction?.payload || {},
      } as any,
    });
    logger.info('Workflow rule created', { ruleId: rule.id, userId: req.userId });
    res.status(201).json({ status: 'success', data: { rule: serializeDecimals(rule) } });
  } catch (error) {
    return next(error);
  }
};

export const listRules = async (
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const rules = await prisma.workflowRule.findMany({ orderBy: { createdAt: 'desc' } });
    res.json({ status: 'success', data: { rules: serializeDecimals(rules) } });
  } catch (error) {
    return next(error);
  }
};

export const updateRule = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const data = updateRuleSchema.parse(req.body);

    const existing = await prisma.workflowRule.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Workflow rule not found' });
    }

    const fallbackAction = Array.isArray(data.actions) && data.actions.length > 0 ? data.actions[0] : undefined;
    const rule = await prisma.workflowRule.update({
      where: { id },
      data: {
        ...data,
        action: data.action || fallbackAction?.type || undefined,
        payload: data.payload || fallbackAction?.payload || undefined,
      } as any,
    });
    res.json({ status: 'success', data: { rule: serializeDecimals(rule) } });
  } catch (error) {
    return next(error);
  }
};

export const deleteRule = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const existing = await prisma.workflowRule.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Workflow rule not found' });
    }
    await prisma.workflowRule.delete({ where: { id } });
    res.json({ status: 'success', message: 'Rule deleted' });
  } catch (error) {
    return next(error);
  }
};

export const triggerWorkflow = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = triggerSchema.parse(req.body);
    await service.trigger(data.trigger, {
      customerId: data.customerId,
      orderId: data.orderId,
      conversationId: data.conversationId,
      status: data.status,
    });
    res.json({ status: 'success', message: 'Workflow triggered' });
  } catch (error) {
    return next(error);
  }
};

export const triggerRuleById = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const data = triggerRuleSchema.parse(req.body);
    await service.triggerRuleById(id, data.customerId);
    res.json({ status: 'success', message: 'Rule triggered' });
  } catch (error) {
    return next(error);
  }
};

export const runScheduledMessages = async (
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const count = await service.runScheduledMessages();
    res.json({ status: 'success', data: { sent: count } });
  } catch (error) {
    return next(error);
  }
};

const followUpService = new FollowUpService();

export const runFollowUps = async (
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const result = await followUpService.processAll();
    res.json({ status: 'success', data: result });
  } catch (error) {
    return next(error);
  }
};

export const listExecutions = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const limit = Math.min(parseInt((req.query.limit as string) || '200'), 500);
    const [scheduledMessages, followUpLogs, workflowExecutions] = await Promise.all([
      prisma.scheduledMessage.findMany({
        include: { customer: { select: { phoneNumber: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      prisma.followUpLog.findMany({
        include: { customer: { select: { phoneNumber: true, name: true } } },
        orderBy: { sentAt: 'desc' },
        take: limit,
      }),
      prisma.workflowExecution.findMany({
        orderBy: { startedAt: 'desc' },
        take: limit,
      }),
    ]);
    res.json({
      status: 'success',
      data: {
        scheduledMessages: serializeDecimals(scheduledMessages),
        followUpLogs: serializeDecimals(followUpLogs),
        workflowExecutions: serializeDecimals(workflowExecutions),
      },
    });
  } catch (error) {
    return next(error);
  }
};
