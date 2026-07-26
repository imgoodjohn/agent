import axios from 'axios';
import prisma from '../config/database';
import { logger } from '../utils/logger';
import { getEnv } from '../config/system';

function getGraphApiUrl(): string {
  return getEnv('META_GRAPH_API_URL') || 'https://graph.facebook.com/v18.0';
}

export class WhatsAppSenderService {
  private async canSendFreeForm(phone: string, windowReferenceTime?: Date): Promise<boolean> {
    const conversation = await prisma.conversation.findFirst({
      where: {
        customer: { phoneNumber: phone },
        lastCustomerMessageAt: { not: null },
      },
      orderBy: { lastCustomerMessageAt: 'desc' },
      select: { lastCustomerMessageAt: true },
    });
    const lastTime = conversation?.lastCustomerMessageAt
      ? new Date(conversation.lastCustomerMessageAt).getTime()
      : 0;
    const refTime = windowReferenceTime ? new Date(windowReferenceTime).getTime() : Date.now();
    const latest = Math.max(lastTime, refTime);
    return Date.now() - latest < 24 * 60 * 60 * 1000;
  }

  async sendTemplate(phone: string, templateName: string, languageCode = 'zh_CN', templateParams?: any[]) {
    const components: any[] = [];

    if (templateParams && templateParams.length > 0) {
      components.push({
        type: 'body',
        parameters: templateParams.map((value) => ({
          type: typeof value === 'object' ? value.type || 'text' : 'text',
          text: typeof value === 'object' ? value.text || String(value) : String(value),
        })),
      });
    }

    const message: any = {
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode },
      },
    };

    if (components.length > 0) {
      message.template.components = components;
    }

    return this.sendRaw(phone, message);
  }

  async sendText(phone: string, text: string, windowReferenceTime?: Date) {
    const windowOpen = await this.canSendFreeForm(phone, windowReferenceTime);
    if (!windowOpen) {
      logger.warn('WhatsApp 24h conversation window closed, free-form text not sent', { phone });
      return { sent: false, reason: 'window_closed', error: 'WhatsApp 24-hour conversation window is closed; use a template message or wait for the customer to reply first' };
    }

    const parts = text.split('__MSG_SPLIT__').map((s) => s.trim()).filter(Boolean);
    const chunks: string[] = [];
    for (const part of parts) {
      if (part.length <= 1000) {
        chunks.push(part);
      } else {
        chunks.push(...this.splitLongText(part, 1000));
      }
    }

    const results: any[] = [];
    for (const chunk of chunks) {
      results.push(await this.sendRaw(phone, { type: 'text', text: { body: chunk } }));
    }
    return { sent: results.every((r) => r.sent), messageIds: results.map((r) => r.messageId).filter(Boolean) };
  }

  async sendImage(phone: string, imageUrl: string, caption?: string, windowReferenceTime?: Date) {
    const windowOpen = await this.canSendFreeForm(phone, windowReferenceTime);
    if (!windowOpen) {
      logger.warn('WhatsApp 24h conversation window closed, free-form image not sent', { phone });
      return { sent: false, reason: 'window_closed', error: 'WhatsApp 24-hour conversation window is closed; use a template message or wait for the customer to reply first' };
    }

    let link = imageUrl;
    if (link.startsWith('/')) {
      const base = getEnv('PUBLIC_HOST') || getEnv('API_BASE_URL') || '';
      link = `${base.replace(/\/$/, '')}${link}`;
    }
    if (!link.startsWith('http')) {
      return { sent: false, error: `Invalid image URL: ${imageUrl}` };
    }
    return this.sendRaw(phone, { type: 'image', image: { link, caption } });
  }

  private splitLongText(text: string, maxLength: number): string[] {
    const chunks: string[] = [];
    let remaining = text;
    while (remaining.length > maxLength) {
      let cut = remaining.lastIndexOf('\n', maxLength);
      if (cut < maxLength * 0.5) cut = remaining.lastIndexOf(' ', maxLength);
      if (cut <= 0) cut = maxLength;
      chunks.push(remaining.slice(0, cut).trim());
      remaining = remaining.slice(cut).trim();
    }
    if (remaining) chunks.push(remaining);
    return chunks;
  }

  private async sendRaw(phone: string, message: any) {
    const config = await prisma.integrationConfig.findFirst({ where: { isActive: true } });
    if (!config?.whatsappAccessToken || !config.whatsappPhoneNumberId) {
      logger.warn('WhatsApp not configured, message not sent', { phone });
      return { sent: false, reason: 'not_configured' };
    }

    if (config.testMode) {
      logger.info('WhatsApp TEST mode: message generated but not sent', { phone, message });
      return { sent: false, testMode: true, reason: 'test_mode' };
    }

    const response = await axios.post(
      `${getGraphApiUrl()}/${config.whatsappPhoneNumberId}/messages`,
      {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: phone,
        ...message,
      },
      {
        headers: { Authorization: `Bearer ${config.whatsappAccessToken}` },
        timeout: 30000,
      }
    );

    logger.info('WhatsApp message sent', { phone, messageId: response.data.messages?.[0]?.id });
    return { sent: true, messageId: response.data.messages?.[0]?.id };
  }
}
