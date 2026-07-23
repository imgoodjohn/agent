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
  private concurrency = parseInt(process.env.WHATSAPP_QUEUE_CONCURRENCY || '5', 10);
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

  private async processJob(job: WhatsAppJob): Promise<void> {
    const startTime = Date.now();

    try {
      if (job.type === 'incoming') {
        await this.processIncoming(job.phone, job.message);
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

  private async processIncoming(phone: string, message: any): Promise<void> {
    // 1. 查找或创建客户
    let customer = await prisma.customer.findUnique({ where: { phoneNumber: phone } });

    if (!customer) {
      const profile = message.profile;
      customer = await prisma.customer.create({
        data: {
          phoneNumber: phone,
          name: profile?.name || undefined,
          tags: ['whatsapp', 'new_customer'],
        },
      });
      logger.info('New customer created from WhatsApp queue', { customerId: customer.id, phone });
    }

    const messageType = message.type || 'text';
    let metadata: any = {};
    let result;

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

    // 3. 按消息类型处理
    if (messageType === 'text') {
      const text = message.text?.body || '';
      if (!text) return;
      result = await this.chat.processText(customer.id, text, history);
      metadata = { type: 'text' };
    } else if (messageType === 'audio' || messageType === 'voice') {
      const audioId = message.audio?.id || message.voice?.id;
      metadata = { audioId };

      if (audioId) {
        try {
          const { buffer, mimeType, audioUrl } = await this.media.processWhatsAppAudio(audioId);
          metadata.audioUrl = audioUrl;
          result = await this.chat.processVoice(customer.id, buffer, mimeType, history);
        } catch (error: any) {
          logger.error('Failed to process WhatsApp audio', { error: error.message, audioId });
          result = await this.chat.processText(customer.id, '[语音消息处理失败]', history);
        }
      } else {
        result = await this.chat.processText(customer.id, '[语音消息]', history);
      }
    } else if (messageType === 'image') {
      const caption = message.image?.caption || '[图片]';
      const imageId = message.image?.id;
      metadata = { mediaId: imageId };

      if (imageId) {
        try {
          const { buffer, mimeType, imageUrl } = await this.media.processWhatsAppImage(imageId);
          metadata.imageUrl = imageUrl;
          result = await this.chat.processImageFromBuffer(customer.id, buffer, mimeType, caption, history);
        } catch (error: any) {
          logger.error('Failed to process WhatsApp image', { error: error.message, imageId });
          result = await this.chat.processImage(customer.id, caption, history);
        }
      } else {
        result = await this.chat.processImage(customer.id, caption, history);
      }
    } else if (messageType === 'document') {
      const filename = message.document?.filename || '[文档]';
      metadata = { mediaId: message.document?.id };
      result = await this.chat.processText(customer.id, `[文档] ${filename}`, history);
    } else {
      result = await this.chat.processText(customer.id, `[${messageType}消息]`, history);
    }

    if (!result) return;

    // 4. 保存客户消息（语音/图片保存转录/描述文本，原文文件不进入上下文）
    const customerMessage: any = {
      id: message.id || this.generateId(),
      from: 'customer',
      type: messageType,
      content: result.originalText || message.text?.body || message.image?.caption || `[${messageType}消息]`,
      contentZh: result.originalTextZh,
      timestamp: new Date().toISOString(),
      metadata,
    };

    if (result.confidence !== undefined) {
      customerMessage.metadata = { ...customerMessage.metadata, confidence: result.confidence };
    }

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

    // 6. 添加建议标签
    if (result.suggestedTags && result.suggestedTags.length > 0) {
      const currentTags = customer.tags || [];
      const newTags = result.suggestedTags.filter((tag) => !currentTags.includes(tag));
      if (newTags.length > 0) {
        await prisma.customer.update({
          where: { id: customer.id },
          data: { tags: { push: newTags } },
        });
      }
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
