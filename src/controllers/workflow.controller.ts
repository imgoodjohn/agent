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
  ]),
  delayMinutes: z.number().int().min(0).default(0),
  action: z.enum(['send_message', 'add_tag']),
  payload: z.record(z.any()),
  isActive: z.boolean().optional().default(true),
});

const updateRuleSchema = ruleSchema.partial();

const triggerSchema = z.object({
  trigger: z.string(),
  customerId: z.string().uuid(),
  orderId: z.string().uuid().optional(),
  status: z.string().optional(),
});

const triggerRuleSchema = z.object({
  customerId: z.string().uuid(),
});

const service = new WorkflowService();

export const createRule = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = ruleSchema.parse(req.body);
    const rule = await prisma.workflowRule.create({ data });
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
    const rule = await prisma.workflowRule.update({ where: { id }, data });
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
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const [scheduledMessages, followUpLogs] = await Promise.all([
      prisma.scheduledMessage.findMany({
        include: { customer: { select: { phoneNumber: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      prisma.followUpLog.findMany({
        include: { customer: { select: { phoneNumber: true, name: true } } },
        orderBy: { sentAt: 'desc' },
        take: 200,
      }),
    ]);
    res.json({
      status: 'success',
      data: {
        scheduledMessages: serializeDecimals(scheduledMessages),
        followUpLogs: serializeDecimals(followUpLogs),
      },
    });
  } catch (error) {
    return next(error);
  }
};
