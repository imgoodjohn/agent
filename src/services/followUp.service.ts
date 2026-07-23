import prisma from '../config/database';
import { logger } from '../utils/logger';

const TEMPLATES: Record<string, string> = {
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
      where: {
        status: { not: 'closed' },
      },
      include: {
        customer: {
          select: { id: true, phoneNumber: true },
        },
      },
    });

    let sent = 0;
    let skipped = 0;

    for (const conv of conversations) {
      const lastMsg = conv.lastMessageAt;
      const lastCustomerMsg = conv.lastCustomerMessageAt;

      // 1. No interaction for 12h
      if (lastMsg && lastMsg < twelveHoursAgo) {
        const logged = await this.sendFollowUp(conv.customer.id, 'no_interaction_12h', TEMPLATES.no_interaction_12h);
        if (logged) sent++;
        else skipped++;
      }

      // 2. Meta 24h window expiring within next hour
      if (
        lastCustomerMsg &&
        lastCustomerMsg >= twentyFourHoursAgo &&
        lastCustomerMsg <= twentyThreeHoursAgo
      ) {
        const logged = await this.sendFollowUp(conv.customer.id, 'window_expiring_24h', TEMPLATES.window_expiring_24h);
        if (logged) sent++;
        else skipped++;
      }

      // 3. Abandoned conversation (unread and older than 24h)
      if (conv.status === 'unread' && lastMsg && lastMsg < twentyFourHoursAgo) {
        const logged = await this.sendFollowUp(conv.customer.id, 'abandoned', TEMPLATES.abandoned);
        if (logged) sent++;
        else skipped++;
      }
    }

    return { sent, skipped };
  }

  private async sendFollowUp(customerId: string, trigger: string, content: string): Promise<boolean> {
    try {
      const existing = await prisma.followUpLog.findUnique({
        where: { customerId_trigger: { customerId, trigger } },
      });

      if (existing) return false;

      await prisma.$transaction([
        prisma.scheduledMessage.create({
          data: {
            customerId,
            content,
            scheduledAt: new Date(),
          },
        }),
        prisma.followUpLog.create({
          data: {
            customerId,
            trigger,
            sentAt: new Date(),
          },
        }),
      ]);

      return true;
    } catch (error: any) {
      logger.error('Send follow-up failed', { customerId, trigger, error: error.message });
      return false;
    }
  }
}
