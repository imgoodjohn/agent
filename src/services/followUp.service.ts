import prisma from '../config/database';
import { logger } from '../utils/logger';
import { tagService } from './tag.service';

const DEFAULT_TEMPLATES: Record<string, string> = {
  no_interaction_12h: '您好，我们注意到您暂时没有回复。如有任何疑问，欢迎随时联系客服。',
  window_expiring_24h: '您好，您的会话窗口即将关闭，这是最后的合规营销消息。如有需要请回复此消息。',
  abandoned: '您好，您之前的咨询还未完成。我们为您准备了专属优惠，回复可继续服务。',
};

export class FollowUpService {
  async processAll(): Promise<{ sent: number; skipped: number }> {
    const now = new Date();
    const twelveHoursAgo = new Date(now.getTime() - 12 * 60 * 60 * 1000);
    const twentyThreeHoursAgo = new Date(now.getTime() - 23 * 60 * 60 * 1000);
    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const conversations = await prisma.conversation.findMany({
      include: {
        customer: {
          select: { id: true, phoneNumber: true, name: true, tags: true },
        },
      },
    });

    let sent = 0;
    let skipped = 0;

    // Pre-load active rules for the three time-based triggers
    const rules = await prisma.workflowRule.findMany({
      where: {
        isActive: true,
        trigger: { in: ['no_interaction_12h', 'window_expiring_24h', 'abandoned'] },
      },
    });
    const ruleByTrigger: Record<string, typeof rules[0] | undefined> = {};
    for (const rule of rules) {
      ruleByTrigger[rule.trigger] = rule;
    }

    for (const conv of conversations) {
      const lastMsg = conv.lastMessageAt;
      const lastCustomerMsg = conv.lastCustomerMessageAt;

      // 1. No interaction for 12h
      if (lastMsg && lastMsg < twelveHoursAgo) {
        const result = await this.processTrigger(
          conv.customer,
          'no_interaction_12h',
          ruleByTrigger['no_interaction_12h']
        );
        result ? sent++ : skipped++;
      }

      // 2. Meta 24h window expiring within next hour
      if (
        lastCustomerMsg &&
        lastCustomerMsg >= twentyFourHoursAgo &&
        lastCustomerMsg <= twentyThreeHoursAgo
      ) {
        const result = await this.processTrigger(
          conv.customer,
          'window_expiring_24h',
          ruleByTrigger['window_expiring_24h']
        );
        result ? sent++ : skipped++;
      }

      // 3. Abandoned conversation (unread and older than 24h)
      if (conv.status === 'unread' && lastMsg && lastMsg < twentyFourHoursAgo) {
        const result = await this.processTrigger(
          conv.customer,
          'abandoned',
          ruleByTrigger['abandoned']
        );
        result ? sent++ : skipped++;
      }
    }

    return { sent, skipped };
  }

  async handleOrderStatusChanged(customerId: string, orderId: string, status: string): Promise<void> {
    if (status !== 'no_answer' && status !== 'abandoned') return;

    try {
      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { id: true, phoneNumber: true, tags: true },
      });
      if (!customer) return;

      const conv = await prisma.conversation.findFirst({
        where: { customerId },
        orderBy: { lastMessageAt: 'desc' },
        select: { lastCustomerMessageAt: true },
      });

      const windowMs = 24 * 60 * 60 * 1000;
      const withinWindow = conv?.lastCustomerMessageAt
        ? Date.now() - conv.lastCustomerMessageAt.getTime() < windowMs
        : false;

      const trigger = status === 'no_answer' ? 'order_no_answer' : 'order_abandoned';

      const rule = await prisma.workflowRule.findFirst({
        where: { isActive: true, trigger },
      });

      const defaultMessages: Record<string, string> = {
        order_no_answer: '您好，我们尝试联系您但未能接通。如有需要请随时回复此消息，我们将第一时间为您服务。',
        order_abandoned: '您好，您之前的订单还未完成。如需继续，请回复此消息，我们将为您保留专属优惠。',
      };

      const delayMs = ((rule as any)?.delayMinutes || 0) * 60 * 1000;
      const content = (rule?.payload as any)?.message || defaultMessages[trigger];

      if (withinWindow) {
        await prisma.scheduledMessage.create({
          data: {
            customerId: customer.id,
            content,
            scheduledAt: new Date(Date.now() + delayMs),
            context: { trigger, orderId },
          },
        });
      } else {
        await prisma.scheduledMessage.create({
          data: {
            customerId: customer.id,
            content,
            scheduledAt: new Date(Date.now() + delayMs),
            context: { trigger, orderId, deferred: true },
          },
        });
      }

      logger.info('Order status follow-up scheduled', { customerId, orderId, status, trigger });
    } catch (error: any) {
      logger.error('handleOrderStatusChanged failed', { customerId, orderId, status, error: error.message });
    }
  }

  private async processTrigger(
    customer: { id: string; phoneNumber: string; tags: string[] },
    trigger: string,
    rule?: { action: string; payload: any; id: string; delayMinutes: number }
  ): Promise<boolean> {
    try {
      const existing = await prisma.followUpLog.findUnique({
        where: { customerId_trigger: { customerId: customer.id, trigger } },
      });

      if (existing) return false;

      const action = rule?.action || 'send_message';
      const payload = (rule?.payload as any) || {};

      if (action === 'add_tag') {
        const rawTag = payload.tag || DEFAULT_TEMPLATES[trigger]?.slice(0, 10) || trigger;
        const tagIds = await tagService.ensureTags([rawTag]);
        const tagId = tagIds[0];
        const currentTags = Array.isArray(customer.tags) ? customer.tags : [];
        if (!currentTags.includes(tagId)) {
          await prisma.customer.update({
            where: { id: customer.id },
            data: { tags: { push: tagId } },
          });
        }
      } else {
        const content = payload.message || DEFAULT_TEMPLATES[trigger] || trigger;
        const delayMs = (rule?.delayMinutes || 0) * 60 * 1000;
        await prisma.scheduledMessage.create({
          data: {
            customerId: customer.id,
            content,
            scheduledAt: new Date(Date.now() + delayMs),
            context: { trigger, ruleId: rule?.id },
          },
        });
      }

      await prisma.followUpLog.create({
        data: {
          customerId: customer.id,
          trigger,
          sentAt: new Date(),
        },
      });

      return true;
    } catch (error: any) {
      logger.error('Process follow-up trigger failed', { customerId: customer.id, trigger, error: error.message });
      return false;
    }
  }
}
