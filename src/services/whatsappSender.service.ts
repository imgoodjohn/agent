import axios from 'axios';
import prisma from '../config/database';
import { logger } from '../utils/logger';

const GRAPH_API = process.env.META_GRAPH_API_URL || 'https://graph.facebook.com/v18.0';

export class WhatsAppSenderService {
  async sendTemplate(phone: string, templateName: string, languageCode = 'zh_CN') {
    return this.sendRaw(phone, {
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode },
      },
    });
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
      `${GRAPH_API}/${config.whatsappPhoneNumberId}/messages`,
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
