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
            fields: 'spend,impressions,actions',
            date_preset: 'lifetime',
          });

          const insight = insights.data?.[0] || {};
          const spend = parseFloat(insight.spend || 0);
          const impressions = parseInt(insight.impressions || 0, 10);
          const leadAction = (insight.actions || []).find((a: any) => a.action_type === 'lead');
          const leads = leadAction ? parseInt(leadAction.value, 10) : 0;
          const cpl = leads > 0 ? spend / leads : null;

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
              leads,
              cpl,
              lastSyncedAt: new Date(),
            },
            update: {
              name: campaign.name || undefined,
              status: campaign.status || undefined,
              budget: campaign.daily_budget ? parseFloat(campaign.daily_budget) / 100 : undefined,
              spend,
              impressions,
              leads,
              cpl,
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

  async syncAllAccounts(): Promise<SyncResult[]> {
    const accounts = await prisma.metaAdAccount.findMany({ where: { isActive: true } });
    const results: SyncResult[] = [];
    for (const account of accounts) {
      results.push(await this.syncAccount(account.id));
    }
    return results;
  }

  async aggregateDailyReport(accountId: string): Promise<void> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const campaigns = await prisma.metaAdCampaign.findMany({ where: { accountId } });
    const totalSpend = campaigns.reduce((sum, c) => sum + (c.spend?.toNumber() || 0), 0);
    const totalImpressions = campaigns.reduce((sum, c) => sum + c.impressions, 0);
    const totalLeads = campaigns.reduce((sum, c) => sum + c.leads, 0);
    const cpl = totalLeads > 0 ? totalSpend / totalLeads : null;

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
        leads: totalLeads,
        cpl,
      },
      update: {
        spend: totalSpend,
        impressions: totalImpressions,
        leads: totalLeads,
        cpl,
      },
    });
  }

  async applyBudgetRules(): Promise<any[]> {
    const rules = await prisma.budgetRule.findMany({ where: { isActive: true } });
    const campaigns = await prisma.metaAdCampaign.findMany({
      where: { status: { not: 'PAUSED' } },
      include: { account: true },
    });

    const results: any[] = [];

    for (const campaign of campaigns) {
      for (const rule of rules) {
        const value = rule.metric === 'cpl' ? campaign.cpl?.toNumber() || 0 : campaign.spend?.toNumber() || 0;
        const threshold = rule.threshold.toNumber();
        let matches = false;

        if (rule.operator === 'gt' && value > threshold) matches = true;
        if (rule.operator === 'lt' && value < threshold) matches = true;
        if (rule.operator === 'eq' && Math.abs(value - threshold) < 0.001) matches = true;

        if (!matches) continue;

        let newStatus = campaign.status;
        let newBudget = campaign.budget?.toNumber() || 0;

        if (rule.action === 'pause') {
          newStatus = 'PAUSED';
        } else if (rule.action === 'increase' && rule.amount) {
          newBudget += rule.amount.toNumber();
        } else if (rule.action === 'decrease' && rule.amount) {
          newBudget = Math.max(0, newBudget - rule.amount.toNumber());
        }

        if (newStatus !== campaign.status || Math.abs(newBudget - (campaign.budget?.toNumber() || 0)) > 0.001) {
          try {
            await this.apiPost(`/${campaign.externalId}`, campaign.account.accessToken, {
              status: newStatus,
              daily_budget: Math.round(newBudget * 100),
            });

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
