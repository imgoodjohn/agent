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
  adsets: number;
  spend: number;
  leads: number;
  errors: string[];
}

interface InsightValues {
  spend: number;
  impressions: number;
  clicks: number;
  leads: number;
  conversions: number;
  conversionValue: number;
}

function parseInsight(insight: any): InsightValues {
  const spend = parseFloat(insight.spend || 0) || 0;
  const impressions = parseInt(insight.impressions || 0, 10) || 0;
  const clicks = parseInt(insight.clicks || 0, 10) || 0;
  const leadAction = (insight.actions || []).find((a: any) => a.action_type === 'lead');
  const leads = leadAction ? parseInt(leadAction.value, 10) || 0 : 0;
  const conversionAction = (insight.actions || []).find((a: any) => a.action_type === 'offsite_conversion');
  const conversions = conversionAction ? parseInt(conversionAction.value, 10) || 0 : 0;
  const conversionValue = parseFloat((insight.action_values || []).find((a: any) => a.action_type === 'offsite_conversion')?.value || 0) || 0;
  return { spend, impressions, clicks, leads, conversions, conversionValue };
}

function calculateMetrics(values: InsightValues) {
  const { spend, impressions, clicks, leads, conversionValue } = values;
  return {
    cpl: leads > 0 ? spend / leads : null,
    ctr: impressions > 0 ? (clicks / impressions) * 100 : null,
    cpc: clicks > 0 ? spend / clicks : null,
    roas: spend > 0 ? conversionValue / spend : null,
  };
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
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(data)) {
      params.append(key, String(value));
    }
    const response = await axios.post(`${getMetaBaseUrl()}${path}`, params.toString(), {
      params: { access_token: token },
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 30000,
    });
    return response.data;
  }

  private toDateOnly(input: string | Date): Date {
    const str = typeof input === 'string' ? input : input.toISOString().split('T')[0];
    return new Date(`${str}T00:00:00.000Z`);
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
      adsets: 0,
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

      const syncedDates = new Set<string>();

      for (const campaign of campaigns) {
        try {
          const campaignRecord = await prisma.metaAdCampaign.upsert({
            where: { externalId: campaign.id },
            create: {
              externalId: campaign.id,
              accountId: account.id,
              name: campaign.name || '',
              status: campaign.status || 'UNKNOWN',
              budget: campaign.daily_budget ? parseFloat(campaign.daily_budget) / 100 : null,
            },
            update: {
              name: campaign.name || undefined,
              status: campaign.status || undefined,
              budget: campaign.daily_budget ? parseFloat(campaign.daily_budget) / 100 : undefined,
            },
          });

          await this.syncCampaignInsights(campaignRecord, account.accessToken, syncedDates);
          await this.syncAdsets(campaignRecord, account.accessToken, result);

          const latest = await prisma.metaAdCampaignInsight.findFirst({
            where: { campaignId: campaignRecord.id, hour: null },
            orderBy: { date: 'desc' },
          });

          if (latest) {
            await prisma.metaAdCampaign.update({
              where: { id: campaignRecord.id },
              data: {
                spend: latest.spend,
                impressions: latest.impressions,
                clicks: latest.clicks,
                leads: latest.leads,
                conversions: latest.conversions,
                conversionValue: latest.conversionValue,
                cpl: latest.cpl,
                ctr: latest.ctr,
                cpc: latest.cpc,
                roas: latest.roas,
                lastSyncedAt: new Date(),
              },
            });
            result.spend += latest.spend.toNumber();
            result.leads += latest.leads;
          }
        } catch (error: any) {
          logger.error('Sync campaign failed', { campaignId: campaign.id, error: error.message });
          result.errors.push(`Campaign ${campaign.id}: ${error.message}`);
        }
      }

      await prisma.metaAdAccount.update({
        where: { id: account.id },
        data: { lastSyncedAt: new Date() },
      });

      for (const dateStr of syncedDates) {
        await this.aggregateDailyReport(account.id, new Date(dateStr));
      }
    } catch (error: any) {
      logger.error('Sync Meta ad account failed', { accountId: account.id, error: error.message });
      result.errors.push(error.message);
    }

    return result;
  }

  private toDateStr(date: Date | string): string {
    const d = typeof date === 'string' ? new Date(date) : date;
    return d.toISOString().split('T')[0];
  }

  private getLastNDaysRange(n: number): { since: string; until: string } {
    const today = new Date();
    const since = new Date(today);
    since.setDate(today.getDate() - n + 1);
    return { since: this.toDateStr(since), until: this.toDateStr(today) };
  }

  private async syncCampaignInsights(
    campaign: { id: string; accountId: string; externalId: string },
    token: string,
    syncedDates: Set<string>
  ): Promise<void> {
    // Daily slices for the last 3 days (today + 2 prior days) to handle attribution delay and retroactive updates
    const { since, until } = this.getLastNDaysRange(3);
    const insightsData = await this.apiGet(`/${campaign.externalId}/insights`, token, {
      fields: 'spend,impressions,clicks,actions,action_values,date_start,date_stop',
      time_range: JSON.stringify({ since, until }),
      time_increment: 1,
    });

    const rows = insightsData.data || [];
    for (const insight of rows) {
      const values = parseInsight(insight);
      const date = this.toDateOnly(insight.date_start || insight.date_stop || new Date());
      syncedDates.add(date.toISOString());
      const metrics = calculateMetrics(values);
      const dailyWhere = { campaignId: campaign.id, date, hour: null as number | null };
      const existingDaily = await prisma.metaAdCampaignInsight.findFirst({ where: dailyWhere });
      if (existingDaily) {
        await prisma.metaAdCampaignInsight.update({
          where: { id: existingDaily.id },
          data: { ...values, ...metrics },
        });
      } else {
        await prisma.metaAdCampaignInsight.create({
          data: {
            campaignId: campaign.id,
            accountId: campaign.accountId,
            date,
            hour: null,
            ...values,
            ...metrics,
          },
        });
      }
    }

    // Attempt hourly breakdown for today; gracefully fall back if API rejects
    try {
      const todayStr = this.toDateStr(new Date());
      const hourlyData = await this.apiGet(`/${campaign.externalId}/insights`, token, {
        fields: 'spend,impressions,clicks,actions,action_values,date_start,date_stop',
        time_range: JSON.stringify({ since: todayStr, until: todayStr }),
        breakdowns: 'hourly_stats_aggregated_by_advertiser_time_zone',
      });
      const hourlyRows = hourlyData.data || [];
      for (const row of hourlyRows) {
        const hour = row.hourly_stats_aggregated_by_advertiser_time_zone
          ? parseInt(String(row.hourly_stats_aggregated_by_advertiser_time_zone).split(':')[0], 10)
          : undefined;
        if (hour === undefined || Number.isNaN(hour)) continue;
        const values = parseInsight(row);
        const date = this.toDateOnly(row.date_start || todayStr);
        const metrics = calculateMetrics(values);
        const existingHourly = await prisma.metaAdCampaignInsight.findFirst({
          where: { campaignId: campaign.id, date, hour },
        });
        if (existingHourly) {
          await prisma.metaAdCampaignInsight.update({
            where: { id: existingHourly.id },
            data: { ...values, ...metrics },
          });
        } else {
          await prisma.metaAdCampaignInsight.create({
            data: {
              campaignId: campaign.id,
              accountId: campaign.accountId,
              date,
              hour,
              ...values,
              ...metrics,
            },
          });
        }
      }
    } catch (e: any) {
      logger.debug('Hourly Meta insights not available', { campaignId: campaign.externalId, error: e.message });
    }
  }

  private async syncAdsets(
    campaign: { id: string; accountId: string; externalId: string },
    token: string,
    result: SyncResult
  ): Promise<void> {
    const adsetsData = await this.apiGet(`/${campaign.externalId}/adsets`, token, {
      fields: 'id,name,status,daily_budget,budget_remaining',
      limit: 100,
    });

    const adsets = adsetsData.data || [];
    result.adsets += adsets.length;

    for (const adset of adsets) {
      try {
        const { since, until } = this.getLastNDaysRange(3);
        const insights = await this.apiGet(`/${adset.id}/insights`, token, {
          fields: 'spend,impressions,clicks,actions,action_values,date_start,date_stop',
          time_range: JSON.stringify({ since, until }),
          time_increment: 1,
        });

        const sorted = (insights.data || []).slice().sort(
          (a: any, b: any) => new Date(b.date_start || b.date_stop).getTime() - new Date(a.date_start || a.date_stop).getTime()
        );
        const latest = sorted[0] || {};
        const values = parseInsight(latest);
        const metrics = calculateMetrics(values);

        await prisma.metaAdAdset.upsert({
          where: { externalId: adset.id },
          create: {
            externalId: adset.id,
            campaignId: campaign.id,
            accountId: campaign.accountId,
            name: adset.name || '',
            status: adset.status || 'UNKNOWN',
            budget: adset.daily_budget ? parseFloat(adset.daily_budget) / 100 : null,
            ...values,
            ...metrics,
            lastSyncedAt: new Date(),
          },
          update: {
            campaignId: campaign.id,
            accountId: campaign.accountId,
            name: adset.name || undefined,
            status: adset.status || undefined,
            budget: adset.daily_budget ? parseFloat(adset.daily_budget) / 100 : undefined,
            ...values,
            ...metrics,
            lastSyncedAt: new Date(),
          },
        });
      } catch (error: any) {
        logger.error('Sync adset failed', { adsetId: adset.id, error: error.message });
      }
    }
  }

  async syncAllAccounts(threshold?: { mode?: 'all' | 'any' | 'disabled'; minSpend?: number; minLeads?: number; minConversions?: number }): Promise<SyncResult[]> {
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

  private async isBelowThreshold(accountId: string, threshold: { mode?: 'all' | 'any' | 'disabled'; minSpend?: number; minLeads?: number; minConversions?: number }): Promise<boolean> {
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
      case 'all':
        return !(spendOk && leadsOk && conversionsOk);
      case 'any':
      default:
        return !(spendOk || leadsOk || conversionsOk);
    }
  }

  async aggregateDailyReport(accountId: string, date?: Date): Promise<void> {
    const targetDate = date ? new Date(date) : new Date();
    targetDate.setUTCHours(0, 0, 0, 0);

    const insights = await prisma.metaAdCampaignInsight.findMany({
      where: { accountId, date: targetDate, hour: null },
    });

    const totalSpend = insights.reduce((sum, i) => sum + i.spend.toNumber(), 0);
    const totalImpressions = insights.reduce((sum, i) => sum + i.impressions, 0);
    const totalClicks = insights.reduce((sum, i) => sum + i.clicks, 0);
    const totalLeads = insights.reduce((sum, i) => sum + i.leads, 0);
    const totalConversions = insights.reduce((sum, i) => sum + i.conversions, 0);
    const totalConversionValue = insights.reduce((sum, i) => sum + (i.conversionValue?.toNumber() || 0), 0);
    const cpl = totalLeads > 0 ? totalSpend / totalLeads : null;
    const ctr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : null;
    const cpc = totalClicks > 0 ? totalSpend / totalClicks : null;
    const roas = totalSpend > 0 ? totalConversionValue / totalSpend : null;

    await prisma.metaAdReport.upsert({
      where: {
        accountId_reportDate: {
          accountId,
          reportDate: targetDate,
        },
      },
      create: {
        accountId,
        reportDate: targetDate,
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

  async getInsights(accountIds?: string[], startDate?: Date, endDate?: Date, groupBy: 'day' | 'hour' = 'day') {
    const start = startDate || new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    start.setUTCHours(0, 0, 0, 0);
    const end = endDate || new Date();
    end.setUTCHours(23, 59, 59, 999);

    const where: any = {
      date: { gte: start, lte: end },
    };
    if (accountIds && accountIds.length > 0) {
      where.accountId = { in: accountIds };
    }
    if (groupBy === 'hour') {
      where.hour = { not: null };
    } else {
      where.hour = null;
    }

    const insights = await prisma.metaAdCampaignInsight.findMany({
      where,
      include: { campaign: { select: { accountId: true } } },
      orderBy: [{ date: 'asc' }, { hour: 'asc' }],
    });

    const accounts = await prisma.metaAdAccount.findMany({ select: { id: true, name: true } });
    const accountMap = new Map(accounts.map((a) => [a.id, a.name || a.id]));

    const grouped = new Map<string, any>();
    for (const i of insights) {
      const dateKey = groupBy === 'hour' && i.hour !== null
        ? `${i.date.toISOString().split('T')[0]} ${String(i.hour).padStart(2, '0')}:00`
        : i.date.toISOString().split('T')[0];
      const accountName = accountMap.get(i.accountId) || i.accountId;
      const key = `${dateKey}|${accountName}`;
      if (!grouped.has(key)) {
        grouped.set(key, { date: dateKey, account: accountName, spend: 0, impressions: 0, clicks: 0, leads: 0, conversions: 0 });
      }
      const entry = grouped.get(key);
      entry.spend += i.spend.toNumber();
      entry.impressions += i.impressions;
      entry.clicks += i.clicks;
      entry.leads += i.leads;
      entry.conversions += i.conversions;
    }

    return Array.from(grouped.values());
  }

  async getAdsets(accountId?: string) {
    const where: any = {};
    if (accountId) where.accountId = accountId;
    return prisma.metaAdAdset.findMany({
      where,
      include: { campaign: { select: { name: true, externalId: true } } },
      orderBy: { updatedAt: 'desc' },
    });
  }

  private getMetricValue(entity: any, metric: string): number {
    switch (metric) {
      case 'cpl':
        return entity.cpl?.toNumber() || 0;
      case 'spend':
        return entity.spend?.toNumber() || 0;
      case 'roas':
        return entity.roas?.toNumber() || 0;
      case 'ctr':
        return entity.ctr?.toNumber() || 0;
      case 'cpc':
        return entity.cpc?.toNumber() || 0;
      case 'conversions':
        return entity.conversions || 0;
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
      const entities: any[] = [];

      if (rule.scope === 'adset') {
        const where: any = {};
        if (rule.action === 'pause') where.status = { not: 'PAUSED' };
        else if (rule.action === 'activate') where.status = 'PAUSED';
        else where.status = { not: 'PAUSED' };

        if (rule.targetId) {
          where.OR = [
            { externalId: { contains: rule.targetId } },
            { name: { contains: rule.targetId } },
          ];
        }

        entities.push(...await prisma.metaAdAdset.findMany({
          where,
          include: { account: true },
        }));
      } else {
        const where: any = {};
        if (rule.action === 'pause') where.status = { not: 'PAUSED' };
        else if (rule.action === 'activate') where.status = 'PAUSED';
        else where.status = { not: 'PAUSED' };

        if (rule.scope !== 'account' && rule.targetId) {
          where.OR = [
            { externalId: { contains: rule.targetId } },
            { name: { contains: rule.targetId } },
          ];
        }

        entities.push(...await prisma.metaAdCampaign.findMany({
          where,
          include: { account: true },
        }));
      }

      for (const entity of entities) {
        const value = this.getMetricValue(entity, rule.metric);
        const threshold = rule.threshold.toNumber();

        if (!this.compare(value, threshold, rule.operator)) continue;

        let newStatus = entity.status;
        let newBudget = entity.budget?.toNumber() || 0;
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

        const statusChanged = newStatus !== entity.status;
        const budgetChanged = Math.abs(newBudget - currentBudget) > 0.001;

        if (statusChanged || budgetChanged) {
          try {
            const postPayload: any = {};
            if (statusChanged) postPayload.status = newStatus;
            if (budgetChanged) postPayload.daily_budget = Math.round(newBudget * 100);
            await this.apiPost(`/${entity.externalId}`, entity.account.accessToken, postPayload);

            if (rule.scope === 'adset') {
              await prisma.metaAdAdset.update({
                where: { id: entity.id },
                data: { status: newStatus, budget: newBudget },
              });
            } else {
              await prisma.metaAdCampaign.update({
                where: { id: entity.id },
                data: { status: newStatus, budget: newBudget },
              });
            }

            results.push({
              entityId: entity.id,
              externalId: entity.externalId,
              ruleId: rule.id,
              action: rule.action,
              scope: rule.scope,
              newStatus,
              newBudget,
            });
          } catch (error: any) {
            logger.error('Apply budget rule failed', { entityId: entity.id, error: error.message });
            results.push({
              entityId: entity.id,
              ruleId: rule.id,
              action: rule.action,
              error: error.message,
            });
          }
        }
      }
    }

    return results;
  }

  async getDailyReport(accountId?: string, date?: Date) {
    let targetDate = date ? new Date(date) : undefined;
    if (!targetDate) {
      const latest = await prisma.metaAdReport.findFirst({
        where: accountId ? { accountId } : undefined,
        orderBy: { reportDate: 'desc' },
        select: { reportDate: true },
      });
      targetDate = latest?.reportDate ? new Date(latest.reportDate) : new Date();
    }
    targetDate.setUTCHours(0, 0, 0, 0);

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
