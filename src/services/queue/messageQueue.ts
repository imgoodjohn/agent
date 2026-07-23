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

    const allText = batch.every((j) => !j.message?.type || j.message.type === 'text');
    const batchSize = batch.length;

    let messages: any[] = (conversation?.messages as any[]) || [];
    let requiresHuman = false;
    let lastCustomerMessageAt = new Date();

    // 3. 全纯文本才合并；含语音/图片/文档则按顺序一条一条处理
    if (allText) {
      const parts = batch
        .map((j) => ({ type: 'text' as const, content: j.message?.text?.body }))
        .filter((p) => !!p.content);

      if (parts.length === 0) return;

      const history = this.buildHistory(messages);
      const result = await this.chat.processMessage(customer.id, parts, history);
      requiresHuman = result.requiresHuman;

      const customerMessage = this.buildCustomerMessage(firstMessage?.id, 'text', result, batchSize);
      const aiMessage = this.buildAiMessage(result);
      messages = [...messages, customerMessage, aiMessage];

      if (result.content) {
        await this.sender.sendText(phone, result.content);
      }
    } else {
      for (let i = 0; i < batch.length; i++) {
        const job = batch[i];
        const message = job.message;
        const messageType = message?.type || 'text';
        const history = this.buildHistory(messages);

        const part = await this.buildMessagePart(message, i + 1, batchSize);
        if (!part) continue;

        const result = await this.chat.processMessage(customer.id, [part], history);
        if (result.requiresHuman) requiresHuman = true;

        const customerMessage = this.buildCustomerMessage(message?.id || this.generateId(), messageType, result, 1, i + 1);
        const aiMessage = this.buildAiMessage(result);
        messages = [...messages, customerMessage, aiMessage];

        if (result.content) {
          await this.sender.sendText(phone, result.content);
        }
        lastCustomerMessageAt = new Date();
      }
    }

    // 4. 保存会话（只保存转录/描述文本，不保留原始媒体 token）
    if (conversation) {
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          messages: { set: messages },
          status: requiresHuman ? 'processing' : 'unread',
          lastMessageAt: new Date(),
          lastCustomerMessageAt,
        },
      });
    } else {
      await prisma.conversation.create({
        data: {
          customerId: customer.id,
          messages,
          status: requiresHuman ? 'processing' : 'unread',
          lastMessageAt: new Date(),
          lastCustomerMessageAt,
        },
      });
    }
  }

  private async buildMessagePart(
    message: any,
    sequence: number,
    total: number
  ): Promise<{ type: 'text' | 'voice' | 'image' | 'document'; content?: string; buffer?: Buffer; mimeType?: string; caption?: string; audioUrl?: string; imageUrl?: string; sequence: number; total: number } | null> {
    const messageType = message?.type || 'text';

    if (messageType === 'text') {
      const body = message.text?.body;
      if (!body) return null;
      return { type: 'text', content: body, sequence, total };
    }

    if (messageType === 'audio' || messageType === 'voice') {
      const audioId = message.audio?.id || message.voice?.id;
      if (audioId) {
        try {
          const { buffer, mimeType, audioUrl } = await this.media.processWhatsAppAudio(audioId);
          return { type: 'voice', buffer, mimeType, audioUrl, sequence, total };
        } catch (error: any) {
          logger.error('Failed to process WhatsApp audio', { error: error.message, audioId });
          return { type: 'text', content: '[语音消息处理失败]', sequence, total };
        }
      }
      return { type: 'text', content: '[语音消息]', sequence, total };
    }

    if (messageType === 'image') {
      const caption = message.image?.caption || '[图片]';
      const imageId = message.image?.id;
      if (imageId) {
        try {
          const { buffer, mimeType, imageUrl } = await this.media.processWhatsAppImage(imageId);
          return { type: 'image', buffer, mimeType, caption, imageUrl, sequence, total };
        } catch (error: any) {
          logger.error('Failed to process WhatsApp image', { error: error.message, imageId });
          return { type: 'text', content: `[图片] ${caption}`, sequence, total };
        }
      }
      return { type: 'text', content: `[图片] ${caption}`, sequence, total };
    }

    if (messageType === 'document') {
      const filename = message.document?.filename || '[文档]';
      return { type: 'document', content: filename, sequence, total };
    }

    return { type: 'text', content: `[${messageType}消息]`, sequence, total };
  }

  private buildCustomerMessage(messageId: string, messageType: string, result: any, batchSize: number, sequence?: number): any {
    const metadata: any = { messageType, batchSize };
    if (result.audioUrl) metadata.audioUrl = result.audioUrl;
    if (result.imageUrl) metadata.imageUrl = result.imageUrl;
    if (Array.isArray(result.audioUrls)) metadata.audioUrls = result.audioUrls;
    if (Array.isArray(result.imageUrls)) metadata.imageUrls = result.imageUrls;

    return {
      id: messageId || this.generateId(),
      from: 'customer',
      type: messageType,
      content: result.originalText || '[消息]',
      contentZh: result.originalTextZh,
      timestamp: new Date().toISOString(),
      metadata: { ...metadata, confidence: result.confidence, sequence },
    };
  }

  private buildAiMessage(result: any): any {
    return {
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
