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

function isMaskedToken(value: string): boolean {
  return value.includes('...') || value.includes('***');
}

function sanitizeAccount(account: any) {
  const clone = { ...account };
  delete clone.accessToken;
  return clone;
}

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
    res.status(201).json({ status: 'success', data: { account: sanitizeAccount(account) } });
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
    res.json({ status: 'success', data: { accounts: serializeDecimals(accounts.map(sanitizeAccount)) } });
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
    if (data.accessToken && isMaskedToken(data.accessToken)) {
      delete (data as any).accessToken;
    }
    const account = await prisma.metaAdAccount.update({ where: { id }, data });
    res.json({ status: 'success', data: { account: serializeDecimals(sanitizeAccount(account)) } });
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

export const getComparison = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    let start: Date;
    let end: Date;
    if (req.query.startDate && req.query.endDate) {
      start = new Date(req.query.startDate as string);
      end = new Date(req.query.endDate as string);
    } else {
      end = new Date();
      end.setUTCHours(23, 59, 59, 999);
      start = new Date();
      start.setUTCDate(start.getUTCDate() - 7);
      start.setUTCHours(0, 0, 0, 0);
    }

    const where = { reportDate: { gte: start, lte: end } };

    const grouped = await prisma.metaAdReport.groupBy({
      by: ['accountId'],
      where,
      _sum: {
        spend: true,
        impressions: true,
        clicks: true,
        leads: true,
        conversions: true,
        conversionValue: true,
      },
    });

    const accounts = await prisma.metaAdAccount.findMany({
      select: { id: true, name: true, accountId: true },
    });
    const accountMap = new Map(accounts.map((a) => [a.id, a]));

    const comparisons = grouped.map((g) => {
      const spend = (g._sum.spend ?? 0) as number;
      const impressions = (g._sum.impressions ?? 0) as number;
      const clicks = (g._sum.clicks ?? 0) as number;
      const leads = (g._sum.leads ?? 0) as number;
      const conversions = (g._sum.conversions ?? 0) as number;
      const conversionValue = ((g._sum.conversionValue as any) ?? 0) as number;
      const cpl = leads > 0 ? spend / leads : null;
      const ctr = impressions > 0 ? (clicks / impressions) * 100 : null;
      const cpc = clicks > 0 ? spend / clicks : null;
      const roas = spend > 0 ? conversionValue / spend : null;
      const account = accountMap.get(g.accountId);
      return {
        accountId: g.accountId,
        accountName: account?.name || g.accountId,
        externalAccountId: account?.accountId || '',
        spend,
        impressions,
        clicks,
        leads,
        conversions,
        conversionValue,
        cpl,
        ctr,
        cpc,
        roas,
      };
    });

    const trends = await prisma.metaAdReport.findMany({
      where,
      orderBy: { reportDate: 'asc' },
      include: { account: { select: { name: true, accountId: true } } },
    });

    const summary = comparisons.reduce(
      (acc, c) => {
        acc.spend += c.spend;
        acc.impressions += c.impressions;
        acc.clicks += c.clicks;
        acc.leads += c.leads;
        acc.conversions += c.conversions;
        acc.conversionValue += c.conversionValue;
        return acc;
      },
      { spend: 0, impressions: 0, clicks: 0, leads: 0, conversions: 0, conversionValue: 0 }
    );

    res.json({
      status: 'success',
      data: {
        comparisons: serializeDecimals(comparisons),
        trends: serializeDecimals(trends),
        summary: serializeDecimals({
          ...summary,
          cpl: summary.leads > 0 ? summary.spend / summary.leads : null,
          ctr: summary.impressions > 0 ? (summary.clicks / summary.impressions) * 100 : null,
          cpc: summary.clicks > 0 ? summary.spend / summary.clicks : null,
          roas: summary.spend > 0 ? summary.conversionValue / summary.spend : null,
        }),
        startDate: start.toISOString(),
        endDate: end.toISOString(),
      },
    });
  } catch (error) {
    return next(error);
  }
};

export const getInsights = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { accountIds, startDate, endDate, groupBy } = req.query;
    const ids = accountIds ? String(accountIds).split(',') : undefined;
    const start = startDate ? new Date(String(startDate)) : undefined;
    const end = endDate ? new Date(String(endDate)) : undefined;
    const data = await service.getInsights(ids, start, end, (groupBy as 'day' | 'hour') || 'day');
    res.json({ status: 'success', data: { insights: serializeDecimals(data) } });
  } catch (error) {
    return next(error);
  }
};

export const listAdsets = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { accountId } = req.query;
    const adsets = await service.getAdsets(accountId ? String(accountId) : undefined);
    res.json({ status: 'success', data: { adsets: serializeDecimals(adsets) } });
  } catch (error) {
    return next(error);
  }
};
