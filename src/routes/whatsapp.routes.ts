import { Router } from 'express';
import { Request, Response } from 'express';
import prisma from '../config/database';
import { logger } from '../utils/logger';
import crypto from 'crypto';
import { whatsAppQueue } from '../services/queue/messageQueue';

const router = Router();

// Webhook验证（GET请求）
router.get('/webhook', async (req: Request, res: Response) => {
  try {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    // 获取配置的验证token
    const config = await prisma.integrationConfig.findFirst({
      where: { isActive: true },
    });

    if (mode === 'subscribe' && token === config?.whatsappVerifyToken) {
      logger.info('Webhook verified successfully');
      return res.status(200).send(challenge);
    } else {
      logger.warn('Webhook verification failed', { mode, token });
      return res.sendStatus(403);
    }
  } catch (error) {
    logger.error('Webhook verification error', { error });
    return res.sendStatus(500);
  }
});

// Webhook消息接收（POST请求）
router.post('/webhook', async (req: Request, res: Response) => {
  try {
    const body = req.body;

    // 验证签名（可选但推荐）
    const signature = req.headers['x-hub-signature-256'] as string;
    if (signature) {
      const config = await prisma.integrationConfig.findFirst({
        where: { isActive: true },
      });

      if (config?.metaAppSecret) {
        const rawBody = (req as any).rawBody || Buffer.from(JSON.stringify(body));
        const expectedSignature = crypto
          .createHmac('sha256', config.metaAppSecret)
          .update(rawBody)
          .digest('hex');

        if (`sha256=${expectedSignature}` !== signature) {
          logger.warn('Invalid webhook signature');
          return res.sendStatus(403);
        }
      }
    }

    // 快速响应200（WhatsApp要求5秒内响应）
    res.sendStatus(200);

    // 异步入队处理，避免阻塞webhook响应
    if (body.object === 'whatsapp_business_account') {
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          if (change.field === 'messages') {
            const messages = change.value.messages || [];
            for (const message of messages) {
              const phone = message.from;
              const profile = change.value.contacts?.find((c: any) => c.wa_id === phone)?.profile;
              whatsAppQueue.enqueueIncoming(phone, { ...message, profile });
            }
          }
        }
      }
    }

    return;
  } catch (error) {
    logger.error('Webhook processing error', { error });
    return res.sendStatus(500);
  }
});

export default router;
