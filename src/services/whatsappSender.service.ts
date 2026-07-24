import axios from 'axios';
import prisma from '../config/database';
import { logger } from '../utils/logger';
import { getEnv } from '../config/system';

function getGraphApiUrl(): string {
  return getEnv('META_GRAPH_API_URL') || 'https://graph.facebook.com/v18.0';
}

export class WhatsAppSenderService {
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

  async sendText(phone: string, text: string) {
    return this.sendRaw(phone, {
      type: 'text',
      text: { body: text },
    });
  }

  private async sendRaw(phone: string, message: any) {
    const config = await prisma.integrationConfig.findFirst({ where: { isActive: true } });
    if (!config?.whatsappAccessToken || !config.whatsappPhoneNumberId) {
      logger.warn('WhatsApp not configured, message not sent', { phone });
      return { sent: false, reason: 'not_configured' };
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
