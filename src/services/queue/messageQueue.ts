import { logger } from '../../utils/logger';
import prisma from '../../config/database';
import { ChatService } from '../ai/chatService';
import { WhatsAppSenderService } from '../whatsappSender.service';
import { WhatsAppMediaService } from '../whatsapp/mediaService';

type WhatsAppJob =
  | {
      id: string;
      type: 'incoming';
      phone: string;
      message: any;
      retryCount: number;
      createdAt: Date;
    }
  | {
      id: string;
      type: 'outgoing';
      phone: string;
      content?: string;
      templateName?: string;
      templateParams?: any[];
      retryCount: number;
      createdAt: Date;
    };

class WhatsAppQueue {
  private queue: WhatsAppJob[] = [];
  private processing = false;
  private maxRetries = 3;
  private concurrency = parseInt(process.env.WHATSAPP_QUEUE_CONCURRENCY || '10', 10);
  private mergeWindowMs = parseInt(process.env.WHATSAPP_MESSAGE_MERGE_WINDOW_MS || '5000', 10);
  private currentProcessing = 0;
  private sender = new WhatsAppSenderService();
  private chat = new ChatService();
  private media = new WhatsAppMediaService();

  private stats = {
    processed: 0,
    failed: 0,
  };

  public async enqueueIncoming(phone: string, message: any): Promise<string> {
    const job: WhatsAppJob = {
      id: this.generateId(),
      type: 'incoming',
      phone,
      message,
      retryCount: 0,
      createdAt: new Date(),
    };
    this.queue.push(job);
    this.processQueue();
    return job.id;
  }

  public async enqueueOutgoing(
    phone: string,
    content?: string,
    templateName?: string,
    templateParams?: any[]
  ): Promise<string> {
    const job: WhatsAppJob = {
      id: this.generateId(),
      type: 'outgoing',
      phone,
      content,
      templateName,
      templateParams,
      retryCount: 0,
      createdAt: new Date(),
    };
    this.queue.push(job);
    this.processQueue();
    return job.id;
  }

  public getStats() {
    return {
      ...this.stats,
      queueLength: this.queue.length,
      currentProcessing: this.currentProcessing,
      concurrency: this.concurrency,
    };
  }

  private generateId(): string {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  private async processQueue(): Promise<void> {
    if (this.processing || this.currentProcessing >= this.concurrency) {
      return;
    }

    this.processing = true;

    while (this.queue.length > 0 && this.currentProcessing < this.concurrency) {
      const job = this.queue.shift();
      if (!job) continue;

      this.currentProcessing++;
      this.processJob(job).finally(() => {
        this.currentProcessing--;
        if (this.queue.length > 0) {
          this.processQueue();
        }
      });
    }

    this.processing = false;
  }

  private collectIncomingBatch(firstJob: WhatsAppJob): Extract<WhatsAppJob, { type: 'incoming' }>[] {
    const batch: Extract<WhatsAppJob, { type: 'incoming' }>[] = [];
    if (firstJob.type !== 'incoming') return batch;

    const deadline = firstJob.createdAt.getTime() + this.mergeWindowMs;
    batch.push(firstJob);

    let i = 0;
    while (i < this.queue.length) {
      const next = this.queue[i];
      if (
        next.type === 'incoming' &&
        next.phone === firstJob.phone &&
        next.createdAt.getTime() <= deadline
      ) {
        batch.push(this.queue.splice(i, 1)[0] as Extract<WhatsAppJob, { type: 'incoming' }>);
      } else {
        i++;
      }
    }

    return batch;
  }

  private async processJob(job: WhatsAppJob): Promise<void> {
    const startTime = Date.now();

    try {
      if (job.type === 'incoming') {
        const batch = this.collectIncomingBatch(job);
        await this.processIncomingBatch(job.phone, batch);
      } else {
        if (job.templateName) {
          await this.sender.sendTemplate(job.phone, job.templateName, 'zh_CN', job.templateParams);
        } else if (job.content) {
          await this.sender.sendText(job.phone, job.content);
        }
      }

      this.stats.processed++;
      logger.info('WhatsApp job processed', {
        jobId: job.id,
        type: job.type,
        duration: Date.now() - startTime,
      });
    } catch (error: any) {
      logger.error('WhatsApp job failed', { jobId: job.id, error: error.message, retry: job.retryCount });

      if (job.retryCount < this.maxRetries) {
        job.retryCount++;
        const delay = Math.pow(2, job.retryCount) * 1000;
        setTimeout(() => {
          this.queue.push(job);
          this.processQueue();
        }, delay);
      } else {
        this.stats.failed++;
      }
    }
  }

  private async processIncomingBatch(phone: string, batch: Extract<WhatsAppJob, { type: 'incoming' }>[]): Promise<void> {
    // 1. 查找或创建客户
    const firstMessage = batch[0].message;
    let customer = await prisma.customer.findUnique({ where: { phoneNumber: phone } });

    if (!customer) {
      const profile = firstMessage?.profile;
      customer = await prisma.customer.create({
        data: {
          phoneNumber: phone,
          name: profile?.name || undefined,
          tags: ['whatsapp', 'new_customer'],
        },
      });
      logger.info('New customer created from WhatsApp queue', { customerId: customer.id, phone });
    }

    // 2. 查找或创建会话（24小时内未关闭的会话）
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    let conversation = await prisma.conversation.findFirst({
      where: {
        customerId: customer.id,
        status: { in: ['unread', 'read', 'processing'] },
        lastMessageAt: { gte: oneDayAgo },
      },
      orderBy: { lastMessageAt: 'desc' },
    });

    const history = this.buildHistory(conversation?.messages as any[] || []);

    // 3. 合并 n 秒窗口内的所有消息（含文本/语音/图片/文档），预处理成文本后统一进模型
    const parts: Array<{
      type: 'text' | 'voice' | 'image' | 'document';
      content?: string;
      buffer?: Buffer;
      mimeType?: string;
      caption?: string;
      audioUrl?: string;
      imageUrl?: string;
    }> = [];
    const metadata: any = { batchSize: batch.length };

    for (const job of batch) {
      const message = job.message;
      const messageType = message?.type || 'text';

      if (messageType === 'text') {
        const body = message.text?.body;
        if (body) parts.push({ type: 'text', content: body });
      } else if (messageType === 'audio' || messageType === 'voice') {
        const audioId = message.audio?.id || message.voice?.id;
        if (audioId) {
          try {
            const { buffer, mimeType, audioUrl } = await this.media.processWhatsAppAudio(audioId);
            parts.push({ type: 'voice', buffer, mimeType, audioUrl });
            metadata.audioUrl = audioUrl;
          } catch (error: any) {
            logger.error('Failed to process WhatsApp audio', { error: error.message, audioId });
            parts.push({ type: 'text', content: '[语音消息处理失败]' });
          }
        } else {
          parts.push({ type: 'text', content: '[语音消息]' });
        }
      } else if (messageType === 'image') {
        const caption = message.image?.caption || '[图片]';
        const imageId = message.image?.id;
        if (imageId) {
          try {
            const { buffer, mimeType, imageUrl } = await this.media.processWhatsAppImage(imageId);
            parts.push({ type: 'image', buffer, mimeType, caption, imageUrl });
            metadata.imageUrl = imageUrl;
          } catch (error: any) {
            logger.error('Failed to process WhatsApp image', { error: error.message, imageId });
            parts.push({ type: 'text', content: `[图片] ${caption}` });
          }
        } else {
          parts.push({ type: 'text', content: `[图片] ${caption}` });
        }
      } else if (messageType === 'document') {
        const filename = message.document?.filename || '[文档]';
        parts.push({ type: 'document', content: filename });
        metadata.documentId = message.document?.id;
      } else {
        parts.push({ type: 'text', content: `[${messageType}消息]` });
      }
    }

    if (parts.length === 0) return;

    const result = await this.chat.processMessage(customer.id, parts, history);

    // 4. 保存客户消息（只保存转录/描述文本，不保留原始媒体 token）
    const customerMessage: any = {
      id: firstMessage?.id || this.generateId(),
      from: 'customer',
      type: 'mixed',
      content: result.originalText || '[消息]',
      contentZh: result.originalTextZh,
      timestamp: new Date().toISOString(),
      metadata: { ...metadata, confidence: result.confidence },
    };

    const aiMessage = {
      id: this.generateId(),
      from: 'ai',
      content: result.content,
      contentZh: result.contentZh,
      timestamp: new Date().toISOString(),
      metadata: {
        intent: result.intent,
        confidence: result.confidence,
        toolCallCount: result.toolCallCount,
      },
    };

    if (conversation) {
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          messages: { push: [customerMessage, aiMessage] },
          status: result.requiresHuman ? 'processing' : 'unread',
          lastMessageAt: new Date(),
          lastCustomerMessageAt: new Date(),
        },
      });
    } else {
      conversation = await prisma.conversation.create({
        data: {
          customerId: customer.id,
          messages: [customerMessage, aiMessage],
          status: result.requiresHuman ? 'processing' : 'unread',
          lastMessageAt: new Date(),
          lastCustomerMessageAt: new Date(),
        },
      });
    }

    // 5. 发送 AI 回复
    if (result.content) {
      await this.sender.sendText(phone, result.content);
    }
  }

  private buildHistory(messages: any[]): any[] {
    if (!Array.isArray(messages)) return [];
    return messages
      .filter((m) => m.content || m.contentZh)
      .map((m) => ({
        role: m.from === 'customer' ? 'user' : 'assistant',
        content: m.content || m.contentZh || '',
      }));
  }
}

export const whatsAppQueue = new WhatsAppQueue();
