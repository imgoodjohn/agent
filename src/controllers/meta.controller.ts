import { Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../config/database';
import { AuthRequest } from '../middleware/auth';
import { logger } from '../utils/logger';
import { serializeDecimals } from '../utils/serialize';
import { MetaAdService } from '../services/metaAd.service';

const accountSchema = z.object({
  name: z.string().min(1).max(100),
  accountId: z.string().min(1).max(50),
  accessToken: z.string().min(1),
  isActive: z.boolean().optional().default(true),
});

const updateAccountSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  accountId: z.string().min(1).max(50).optional(),
  accessToken: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
});

const budgetRuleSchema = z.object({
  name: z.string().min(1).max(100),
  metric: z.enum(['cpl', 'spend', 'roas', 'ctr', 'cpc', 'conversions']),
  operator: z.enum(['gt', 'lt', 'eq', 'gte', 'lte']),
  threshold: z.number().min(0),
  action: z.enum(['increase', 'decrease', 'pause', 'activate']),
  amount: z.number().min(0).optional(),
  adjustmentType: z.enum(['absolute', 'percent']).optional().default('absolute'),
  scope: z.enum(['account', 'campaign', 'adset']).optional().default('account'),
  targetId: z.string().max(50).optional(),
  isActive: z.boolean().optional().default(true),
});

const updateBudgetRuleSchema = budgetRuleSchema.partial();

const service = new MetaAdService();

export const createAccount = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = accountSchema.parse(req.body);
    const account = await prisma.metaAdAccount.create({ data });
    logger.info('Meta ad account created', { accountId: account.id, userId: req.userId });
    res.status(201).json({ status: 'success', data: { account } });
  } catch (error) {
    return next(error);
  }
};

export const listAccounts = async (
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const accounts = await prisma.metaAdAccount.findMany({ orderBy: { createdAt: 'desc' } });
    res.json({ status: 'success', data: { accounts: serializeDecimals(accounts) } });
  } catch (error) {
    return next(error);
  }
};

export const updateAccount = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const data = updateAccountSchema.parse(req.body);
    const account = await prisma.metaAdAccount.update({ where: { id }, data });
    res.json({ status: 'success', data: { account: serializeDecimals(account) } });
  } catch (error) {
    return next(error);
  }
};

export const deleteAccount = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    await prisma.metaAdAccount.delete({ where: { id } });
    res.json({ status: 'success', message: 'Account deleted' });
  } catch (error) {
    return next(error);
  }
};

export const syncAccount = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const result = await service.syncAccount(id);
    res.json({ status: 'success', data: result });
  } catch (error) {
    return next(error);
  }
};

export const syncAllAccounts = async (
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const results = await service.syncAllAccounts();
    res.json({ status: 'success', data: { results } });
  } catch (error) {
    return next(error);
  }
};

export const createBudgetRule = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = budgetRuleSchema.parse(req.body);
    const rule = await prisma.budgetRule.create({ data });
    res.status(201).json({ status: 'success', data: { rule: serializeDecimals(rule) } });
  } catch (error) {
    return next(error);
  }
};

export const listBudgetRules = async (
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const rules = await prisma.budgetRule.findMany({ orderBy: { createdAt: 'desc' } });
    res.json({ status: 'success', data: { rules: serializeDecimals(rules) } });
  } catch (error) {
    return next(error);
  }
};

export const updateBudgetRule = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const data = updateBudgetRuleSchema.parse(req.body);
    const rule = await prisma.budgetRule.update({ where: { id }, data });
    res.json({ status: 'success', data: { rule: serializeDecimals(rule) } });
  } catch (error) {
    return next(error);
  }
};

export const deleteBudgetRule = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    await prisma.budgetRule.delete({ where: { id } });
    res.json({ status: 'success', message: 'Rule deleted' });
  } catch (error) {
    return next(error);
  }
};

export const applyBudgetRules = async (
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const results = await service.applyBudgetRules();
    res.json({ status: 'success', data: { results } });
  } catch (error) {
    return next(error);
  }
};

export const listCampaigns = async (
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const campaigns = await prisma.metaAdCampaign.findMany({
      orderBy: { updatedAt: 'desc' },
      include: { account: { select: { name: true, accountId: true } } },
    });
    res.json({ status: 'success', data: { campaigns: serializeDecimals(campaigns) } });
  } catch (error) {
    return next(error);
  }
};

export const getDailyReport = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { accountId, date } = req.query;
    const targetDate = date ? new Date(date as string) : undefined;
    const report = await service.getDailyReport(accountId as string | undefined, targetDate);
    res.json({ status: 'success', data: serializeDecimals(report) });
  } catch (error) {
    return next(error);
  }
};
