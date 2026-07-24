import axios from 'axios';
import prisma from '../config/database';
import { logger } from '../utils/logger';
import { getEnv } from '../config/system';

function getMetaBaseUrl(): string {
  return getEnv('META_GRAPH_API_URL') || 'https://graph.facebook.com/v18.0';
}

export interface SyncResult {
  accountId: string;
  campaigns: number;
  spend: number;
  leads: number;
  errors: string[];
}

export class MetaAdService {
  private async apiGet(path: string, token: string, params: Record<string, any> = {}) {
    const response = await axios.get(`${getMetaBaseUrl()}${path}`, {
      params: { ...params, access_token: token },
      timeout: 30000,
    });
    return response.data;
  }

  private async apiPost(path: string, token: string, data: Record<string, any>) {
    const response = await axios.post(`${getMetaBaseUrl()}${path}`, data, {
      params: { access_token: token },
      timeout: 30000,
    });
    return response.data;
  }

  async syncAccount(id: string): Promise<SyncResult> {
    const account = await prisma.metaAdAccount.findUnique({ where: { id } });
    if (!account) {
      throw new Error('Meta ad account not found');
    }
    if (!account.isActive) {
      throw new Error('Meta ad account is inactive');
    }

    const result: SyncResult = {
      accountId: account.id,
      campaigns: 0,
      spend: 0,
      leads: 0,
      errors: [],
    };

    try {
      const campaignsData = await this.apiGet(`/${account.accountId}/campaigns`, account.accessToken, {
        fields: 'id,name,status,daily_budget,budget_remaining',
        limit: 100,
      });

      const campaigns = campaignsData.data || [];
      result.campaigns = campaigns.length;

      for (const campaign of campaigns) {
        try {
          const insights = await this.apiGet(`/${campaign.id}/insights`, account.accessToken, {
            fields: 'spend,impressions,clicks,actions,action_values',
            date_preset: 'lifetime',
          });

          const insight = insights.data?.[0] || {};
          const spend = parseFloat(insight.spend || 0);
          const impressions = parseInt(insight.impressions || 0, 10);
          const clicks = parseInt(insight.clicks || 0, 10);
          const leadAction = (insight.actions || []).find((a: any) => a.action_type === 'lead');
          const leads = leadAction ? parseInt(leadAction.value, 10) : 0;
          const conversionAction = (insight.actions || []).find((a: any) => a.action_type === 'offsite_conversion');
          const conversions = conversionAction ? parseInt(conversionAction.value, 10) : 0;
          const conversionValue = parseFloat((insight.action_values || []).find((a: any) => a.action_type === 'offsite_conversion')?.value || 0);
          const cpl = leads > 0 ? spend / leads : null;
          const ctr = impressions > 0 ? (clicks / impressions) * 100 : null;
          const cpc = clicks > 0 ? spend / clicks : null;
          const roas = spend > 0 ? conversionValue / spend : null;

          await prisma.metaAdCampaign.upsert({
            where: { externalId: campaign.id },
            create: {
              externalId: campaign.id,
              accountId: account.id,
              name: campaign.name || '',
              status: campaign.status || 'UNKNOWN',
              budget: campaign.daily_budget ? parseFloat(campaign.daily_budget) / 100 : null,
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
              lastSyncedAt: new Date(),
            },
            update: {
              name: campaign.name || undefined,
              status: campaign.status || undefined,
              budget: campaign.daily_budget ? parseFloat(campaign.daily_budget) / 100 : undefined,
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
              lastSyncedAt: new Date(),
            },
          });

          result.spend += spend;
          result.leads += leads;
        } catch (error: any) {
          logger.error('Sync campaign failed', { campaignId: campaign.id, error: error.message });
          result.errors.push(`Campaign ${campaign.id}: ${error.message}`);
        }
      }

      await prisma.metaAdAccount.update({
        where: { id: account.id },
        data: { lastSyncedAt: new Date() },
      });

      await this.aggregateDailyReport(account.id);
    } catch (error: any) {
      logger.error('Sync Meta ad account failed', { accountId: account.id, error: error.message });
      result.errors.push(error.message);
    }

    return result;
  }

  async syncAllAccounts(threshold?: { mode?: 'all' | 'any' | 'spend'; minSpend?: number; minLeads?: number; minConversions?: number }): Promise<SyncResult[]> {
    const accounts = await prisma.metaAdAccount.findMany({ where: { isActive: true } });
    const results: SyncResult[] = [];
    for (const account of accounts) {
      if (threshold && await this.isBelowThreshold(account.id, threshold)) {
        logger.info('Meta sync skipped for account due to threshold', { accountId: account.id, threshold });
        continue;
      }
      results.push(await this.syncAccount(account.id));
    }
    return results;
  }

  private async isBelowThreshold(accountId: string, threshold: { mode?: 'all' | 'any' | 'spend' | 'disabled'; minSpend?: number; minLeads?: number; minConversions?: number }): Promise<boolean> {
    if (threshold.mode === 'disabled') return false;
    const latest = await prisma.metaAdReport.findFirst({
      where: { accountId },
      orderBy: { reportDate: 'desc' },
    });
    if (!latest) return false;
    const minSpend = threshold.minSpend ?? 0;
    const minLeads = threshold.minLeads ?? 0;
    const minConversions = threshold.minConversions ?? 0;
    const spendOk = (latest.spend.toNumber() || 0) >= minSpend;
    const leadsOk = (latest.leads || 0) >= minLeads;
    const conversionsOk = (latest.conversions || 0) >= minConversions;

    switch (threshold.mode || 'any') {
      case 'spend':
        return !spendOk;
      case 'all':
        return !(spendOk && leadsOk && conversionsOk);
      case 'any':
      default:
        return !(spendOk || leadsOk || conversionsOk);
    }
  }

  async aggregateDailyReport(accountId: string): Promise<void> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const campaigns = await prisma.metaAdCampaign.findMany({ where: { accountId } });
    const totalSpend = campaigns.reduce((sum, c) => sum + (c.spend?.toNumber() || 0), 0);
    const totalImpressions = campaigns.reduce((sum, c) => sum + c.impressions, 0);
    const totalClicks = campaigns.reduce((sum, c) => sum + c.clicks, 0);
    const totalLeads = campaigns.reduce((sum, c) => sum + c.leads, 0);
    const totalConversions = campaigns.reduce((sum, c) => sum + c.conversions, 0);
    const totalConversionValue = campaigns.reduce((sum, c) => sum + (c.conversionValue?.toNumber() || 0), 0);
    const cpl = totalLeads > 0 ? totalSpend / totalLeads : null;
    const ctr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : null;
    const cpc = totalClicks > 0 ? totalSpend / totalClicks : null;
    const roas = totalSpend > 0 ? totalConversionValue / totalSpend : null;

    await prisma.metaAdReport.upsert({
      where: {
        accountId_reportDate: {
          accountId,
          reportDate: today,
        },
      },
      create: {
        accountId,
        reportDate: today,
        spend: totalSpend,
        impressions: totalImpressions,
        clicks: totalClicks,
        leads: totalLeads,
        conversions: totalConversions,
        conversionValue: totalConversionValue || null,
        cpl,
        ctr,
        cpc,
        roas,
      },
      update: {
        spend: totalSpend,
        impressions: totalImpressions,
        clicks: totalClicks,
        leads: totalLeads,
        conversions: totalConversions,
        conversionValue: totalConversionValue || null,
        cpl,
        ctr,
        cpc,
        roas,
      },
    });
  }

  private getMetricValue(campaign: any, metric: string): number {
    switch (metric) {
      case 'cpl':
        return campaign.cpl?.toNumber() || 0;
      case 'spend':
        return campaign.spend?.toNumber() || 0;
      case 'roas':
        return campaign.roas?.toNumber() || 0;
      case 'ctr':
        return campaign.ctr?.toNumber() || 0;
      case 'cpc':
        return campaign.cpc?.toNumber() || 0;
      case 'conversions':
        return campaign.conversions || 0;
      default:
        return 0;
    }
  }

  private compare(value: number, threshold: number, operator: string): boolean {
    if (operator === 'gt') return value > threshold;
    if (operator === 'gte') return value >= threshold;
    if (operator === 'lt') return value < threshold;
    if (operator === 'lte') return value <= threshold;
    if (operator === 'eq') return Math.abs(value - threshold) < 0.001;
    return false;
  }

  async applyBudgetRules(): Promise<any[]> {
    const rules = await prisma.budgetRule.findMany({ where: { isActive: true } });
    const results: any[] = [];

    for (const rule of rules) {
      const where: any = {};
      if (rule.action === 'pause') {
        where.status = { not: 'PAUSED' };
      } else if (rule.action === 'activate') {
        where.status = 'PAUSED';
      } else {
        where.status = { not: 'PAUSED' };
      }

      if (rule.scope !== 'account' && rule.targetId) {
        where.OR = [
          { externalId: { contains: rule.targetId } },
          { name: { contains: rule.targetId } },
        ];
      }

      const campaigns = await prisma.metaAdCampaign.findMany({
        where,
        include: { account: true },
      });

      for (const campaign of campaigns) {
        const value = this.getMetricValue(campaign, rule.metric);
        const threshold = rule.threshold.toNumber();

        if (!this.compare(value, threshold, rule.operator)) continue;

        let newStatus = campaign.status;
        let newBudget = campaign.budget?.toNumber() || 0;
        const currentBudget = newBudget;

        if (rule.action === 'pause') {
          newStatus = 'PAUSED';
        } else if (rule.action === 'activate') {
          newStatus = 'ACTIVE';
        } else if (rule.action === 'increase' && rule.amount) {
          const amount = rule.amount.toNumber();
          const delta = rule.adjustmentType === 'percent' ? currentBudget * (amount / 100) : amount;
          newBudget += delta;
        } else if (rule.action === 'decrease' && rule.amount) {
          const amount = rule.amount.toNumber();
          const delta = rule.adjustmentType === 'percent' ? currentBudget * (amount / 100) : amount;
          newBudget = Math.max(0, currentBudget - delta);
        }

        const statusChanged = newStatus !== campaign.status;
        const budgetChanged = Math.abs(newBudget - currentBudget) > 0.001;
        if (statusChanged || budgetChanged) {
          try {
            const postPayload: any = {};
            if (statusChanged) postPayload.status = newStatus;
            if (budgetChanged) postPayload.daily_budget = Math.round(newBudget * 100);
            await this.apiPost(`/${campaign.externalId}`, campaign.account.accessToken, postPayload);

            await prisma.metaAdCampaign.update({
              where: { id: campaign.id },
              data: { status: newStatus, budget: newBudget },
            });

            results.push({
              campaignId: campaign.id,
              ruleId: rule.id,
              action: rule.action,
              newStatus,
              newBudget,
            });
          } catch (error: any) {
            logger.error('Apply budget rule failed', { campaignId: campaign.id, error: error.message });
            results.push({
              campaignId: campaign.id,
              ruleId: rule.id,
              error: error.message,
            });
          }
        }
      }
    }

    return results;
  }

  async getDailyReport(accountId?: string, date?: Date) {
    const targetDate = date || new Date();
    targetDate.setHours(0, 0, 0, 0);

    const where: any = { reportDate: targetDate };
    if (accountId) where.accountId = accountId;

    const reports = await prisma.metaAdReport.findMany({
      where,
      include: { account: { select: { name: true, accountId: true } } },
    });

    const summary = reports.reduce(
      (acc, r) => {
        acc.spend += r.spend.toNumber();
        acc.impressions += r.impressions;
        acc.leads += r.leads;
        return acc;
      },
      { spend: 0, impressions: 0, leads: 0 }
    );

    return { reports, summary };
  }
}
