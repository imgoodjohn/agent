import { logger } from '../../utils/logger';
import prisma from '../../config/database';
import { tagService } from '../tag.service';
import { ChatService } from '../ai/chatService';
import { WhatsAppSenderService } from '../whatsappSender.service';
import { WhatsAppMediaService } from '../whatsapp/mediaService';
import { WorkflowService } from '../workflow.service';
import { getWebSocketService } from '../websocket.service';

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
  private currentProcessing = 0;

  private get concurrency(): number {
    return parseInt(process.env.WHATSAPP_QUEUE_CONCURRENCY || '10', 10);
  }

  private get mergeWindowMs(): number {
    return parseInt(process.env.WHATSAPP_MESSAGE_MERGE_WINDOW_MS || '5000', 10);
  }
  private sender = new WhatsAppSenderService();
  private chat = new ChatService();
  private media = new WhatsAppMediaService();
  private workflow = new WorkflowService();
  private pendingWaits = new Map<string, NodeJS.Timeout>();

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

  // 从 tool 执行结果中提取订单上下文，便于后续多轮对话继续跟踪该订单
  private extractOrderContext(toolCalls: any[] = []): { orderId?: string; orderStatus?: string } {
    const orderContext: { orderId?: string; orderStatus?: string } = {};
    for (const call of toolCalls) {
      // create_order and update_order_status always take precedence and overwrite
      if (call?.name === 'create_order' && call?.result?.success && call?.result?.data?.id) {
        orderContext.orderId = call.result.data.id;
        orderContext.orderStatus = call.result.data.status || orderContext.orderStatus;
      }
      if (call?.name === 'update_order_status' && call?.result?.success && call?.result?.data?.id) {
        orderContext.orderId = call.result.data.id;
        orderContext.orderStatus = call.result.data.status || orderContext.orderStatus;
      }
      // check_order_status only fills in if create_order/update_order_status haven't set it yet
      if (call?.name === 'check_order_status' && call?.result?.success && call?.result?.data?.[0]?.id && !orderContext.orderId) {
        const order = call.result.data[0];
        orderContext.orderId = order.id;
        orderContext.orderStatus = order.status || orderContext.orderStatus;
      }
    }
    return orderContext;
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

    // Ensure messages are processed in arrival order regardless of queue position
    batch.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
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
          await this.sender.sendTemplate(job.phone, job.templateName, undefined, job.templateParams);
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
        if (job.type === 'outgoing' && job.content) {
          // Persist failed outgoing messages so they can be retried later
          const customer = await prisma.customer.findFirst({
            where: { phoneNumber: job.phone },
            select: { id: true },
          });
          if (customer) {
            await prisma.scheduledMessage.create({
              data: {
                customerId: customer.id,
                content: job.content,
                scheduledAt: new Date(Date.now() + 5 * 60 * 1000),
                context: { source: 'queue_max_retry', phone: job.phone },
              },
            }).catch((e: any) => logger.error('Failed to persist dead-letter message', { error: e.message }));
          }
        }
      }
    }
  }

  private async processIncomingBatch(phone: string, batch: Extract<WhatsAppJob, { type: 'incoming' }>[]): Promise<void> {
    // 1. 查找或创建客户
    const firstMessage = batch[0].message;
    let customer = await prisma.customer.findUnique({ where: { phoneNumber: phone } });

    if (!customer) {
      const profile = firstMessage?.profile;
      const tagIds = await tagService.ensureTags(['new_customer']);
      customer = await prisma.customer.create({
        data: {
          phoneNumber: phone,
          name: profile?.name || undefined,
          tags: tagIds,
        },
      });
      const newCustomerId = customer.id;
      logger.info('New customer created from WhatsApp queue', { customerId: newCustomerId, phone });
      this.workflow.trigger('customer_created', { customerId: newCustomerId }).catch((error: any) => {
        logger.error('Workflow customer_created trigger failed', { error: error.message, customerId: newCustomerId });
      });
    }

    // 2. 查找或创建会话（同一客户长期保留一个会话，不再按 24h 切分）
    let conversation = await prisma.conversation.findFirst({
      where: {
        customerId: customer.id,
      },
      orderBy: { lastMessageAt: 'desc' },
    });
    if (!conversation) {
      conversation = await prisma.conversation.create({
        data: {
          customerId: customer.id,
          messages: [],
          status: 'unread',
        },
      });
    }

    const batchSize = batch.length;

    let messages: any[] = (conversation?.messages as any[]) || [];
    let requiresHuman = false;
    let lastCustomerMessageAt: Date = new Date();

    // 清除该客户之前挂起的等待超时定时器
    const existingWait = this.pendingWaits.get(customer.id);
    if (existingWait) {
      clearTimeout(existingWait);
      this.pendingWaits.delete(customer.id);
    }

    // 3. 合并窗口内所有消息，按原始顺序组成 parts 一次性进入主 Chat Agent
    const parts: any[] = [];
    const partToMessageId: Map<number, string> = new Map();
    for (let i = 0; i < batch.length; i++) {
      const part = await this.buildMessagePart(batch[i].message);
      if (part) {
        partToMessageId.set(parts.length, batch[i].message?.id || this.generateId());
        parts.push(part);
      }
    }

    if (parts.length === 0) return;

    const prevContext = (conversation?.context as any) || {};
    // 如果会话已经由人工接管或明确要求人工处理，不再走 AI 自动回复
    const isHumanHandling = !!conversation?.assignedTo || prevContext.aiHandling === false;
    if (isHumanHandling) {
      const humanCustomerMessages: any[] = [];
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const messageId = partToMessageId.get(i) || this.generateId();
        humanCustomerMessages.push(this.buildCustomerMessageFromPart(part, messageId, batchSize));
      }
      const lastTs = humanCustomerMessages[humanCustomerMessages.length - 1]?.timestamp;
      const lastCustomerMessageAt2 = lastTs ? new Date(lastTs) : new Date();
      const requiresHuman2 = !conversation?.assignedTo;
      const context2 = {
        ...prevContext,
        aiHandling: false,
        requiresHuman: requiresHuman2,
        reason: requiresHuman2 ? (prevContext.reason || 'human_required') : '',
        language: prevContext.language || 'auto',
        waitForCustomerUntil: undefined,
      };
      const allMessages = [...messages, ...humanCustomerMessages];
      let updatedConversation2: any;
      if (conversation) {
        updatedConversation2 = await prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            messages: allMessages as any,
            status: 'unread',
            lastMessageAt: new Date(),
            lastCustomerMessageAt: lastCustomerMessageAt2,
            context: context2,
          },
        });
      } else {
        updatedConversation2 = await prisma.conversation.create({
          data: {
            customerId: customer.id,
            messages: allMessages,
            status: 'unread',
            lastMessageAt: new Date(),
            lastCustomerMessageAt: lastCustomerMessageAt2,
            context: context2,
          },
        });
      }
      const wsService = getWebSocketService();
      if (wsService) {
        wsService.broadcastConversationUpdate(updatedConversation2.id, {
          status: 'unread',
          aiHandling: false,
          requiresHuman: requiresHuman2,
          language: context2.language,
        });
        for (const m of humanCustomerMessages) {
          wsService.broadcastNewMessage(updatedConversation2.id, m);
        }
        if (requiresHuman2) {
          wsService.broadcastToAllAgents('conversation:needsHuman', {
            conversation: updatedConversation2,
            conversationId: updatedConversation2.id,
            customerId: customer.id,
            customerPhone: customer.phoneNumber,
            customerName: customer.name,
            reason: prevContext.reason || 'human_required',
          });
        }
      }
      this.workflow.trigger('message_received', {
        customerId: customer.id,
        conversationId: updatedConversation2.id,
        orderId: context2.orderId,
        status: context2.orderStatus,
      }).catch((error: any) => logger.error('Workflow message_received trigger failed', { error: error.message, customerId: customer.id, conversationId: updatedConversation2.id }));
      return;
    }

    const history = this.buildHistory(messages);
    const result = await this.chat.processMessage(customer.id, parts, history);
    requiresHuman = result.requiresHuman;

    // Each input part becomes its own customer message in the conversation history
    const customerMessages: any[] = [];
    if (result.parts && result.parts.length > 0) {
      for (let i = 0; i < result.parts.length; i++) {
        const part = result.parts[i];
        customerMessages.push(this.buildPartCustomerMessage(part, partToMessageId.get(i) || this.generateId(), batchSize));
      }
    } else {
      // Fallback for single-part results without the per-part array
      customerMessages.push(this.buildCustomerMessage(firstMessage?.id, (firstMessage?.type || 'text') as string, result, batchSize));
    }

    // Use the timestamp of the last customer message for the 24h window reference
    if (customerMessages.length > 0) {
      const lastTs = customerMessages[customerMessages.length - 1].timestamp;
      if (lastTs) lastCustomerMessageAt = new Date(lastTs);
    }

    const orderContext = this.extractOrderContext(result.toolCalls);

    // 如果 AI 判断客户还没说完，只保存客户消息，不回复，等超时后自动生成最终回复
    let aiMessages: any[] = [];
    let context: any = null;
    let waitSeconds = 10;
    if (result.waitForCustomer) {
      logger.info('AI waiting for more customer input', { customerId: customer.id, phone });
      messages = [...messages, ...customerMessages];

      const cfg = await prisma.aiConfig.findFirst({
        where: { purpose: 'chat', isActive: true },
        select: { waitForCustomerMaxSeconds: true },
      });
      waitSeconds = cfg?.waitForCustomerMaxSeconds ?? 10;
      const waitUntil = Date.now() + waitSeconds * 1000;
      context = {
        ...prevContext,
        ...orderContext,
        aiHandling: true,
        requiresHuman: false,
        waitForCustomerUntil: waitUntil,
        waitSetAt: Date.now(),
        language: result.language || prevContext.language || 'auto',
      };
      this.scheduleWaitTimeout(phone, customer.id, conversation.id, waitSeconds);
    } else {
      // 发送 AI 回复到 WhatsApp，只有真正成功（或 test 模式）才写入会话
      let sendFailed = false;
      let sendFailureReason = '';
      if (result.messages && result.messages.length > 0) {
        for (const part of result.messages) {
          const sendResult = await this.sender.sendText(phone, part.content, lastCustomerMessageAt);
          if (!sendResult.sent && !sendResult.testMode) {
            sendFailed = true;
            sendFailureReason = sendResult.reason || 'send_failed';
            logger.warn('AI reply not sent, falling back to human', { phone, reason: sendFailureReason });
            break;
          }
        }
      } else if (result.content) {
        const sendResult = await this.sender.sendText(phone, result.content, lastCustomerMessageAt);
        if (!sendResult.sent && !sendResult.testMode) {
          sendFailed = true;
          sendFailureReason = sendResult.reason || 'send_failed';
          logger.warn('AI reply not sent, falling back to human', { phone, reason: sendFailureReason });
        }
      }

      if (sendFailed) {
        requiresHuman = true;
        aiMessages = [];
        messages = [...messages, ...customerMessages];
        context = {
          ...prevContext,
          ...orderContext,
          aiHandling: false,
          requiresHuman: true,
          reason: `send_failed:${sendFailureReason}`,
          language: result.language || prevContext.language || 'auto',
          waitForCustomerUntil: undefined,
        };
      } else {
        aiMessages = this.buildAiMessages(result);
        messages = [...messages, ...customerMessages, ...aiMessages];
      }
    }

    // 4. 保存会话（只保存转录/描述文本，不保留原始媒体 token）
    let updatedConversationId = conversation?.id;
    if (!context) {
      context = {
        ...prevContext,
        ...orderContext,
        aiHandling: !requiresHuman,
        requiresHuman: !!requiresHuman,
        reason: result.requiresHumanReason || '',
        language: result.language || prevContext.language || 'auto',
        waitForCustomerUntil: undefined,
      };
    }
    if (conversation) {
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          messages: messages as any,
          status: 'unread',
          lastMessageAt: new Date(),
          lastCustomerMessageAt,
          context,
        },
      });
    } else {
      const created = await prisma.conversation.create({
        data: {
          customerId: customer.id,
          messages,
          status: 'unread',
          lastMessageAt: new Date(),
          lastCustomerMessageAt,
          context,
        },
      });
      updatedConversationId = created.id;
    }

    this.workflow.trigger('message_received', {
      customerId: customer.id,
      conversationId: updatedConversationId,
      orderId: context.orderId,
      status: context.orderStatus,
    }).catch((error: any) => logger.error('Workflow trigger failed', { error: error.message }));

    // 5. 实时广播给所有客服
    const wsService = getWebSocketService();
    if (wsService && updatedConversationId) {
      wsService.broadcastConversationUpdate(updatedConversationId, {
        status: 'unread',
        aiHandling: !requiresHuman,
        requiresHuman: !!requiresHuman,
        language: result.language,
      });
      if (!result.waitForCustomer) {
        for (const m of customerMessages) {
          wsService.broadcastNewMessage(updatedConversationId, m);
        }
        for (const m of aiMessages) {
          wsService.broadcastNewMessage(updatedConversationId, m);
        }
      } else {
        for (const m of customerMessages) {
          wsService.broadcastNewMessage(updatedConversationId, m);
        }
      }
      // 需要人工接管时弹通知
      if (requiresHuman && !result.waitForCustomer) {
        wsService.broadcastToAllAgents('conversation:needsHuman', {
          conversationId: updatedConversationId,
          customerId: customer.id,
          customerPhone: customer.phoneNumber,
          customerName: customer.name,
          reason: (context as any)?.reason || result.requiresHumanReason || 'unknown',
        });
      }
    }
  }

  private async scheduleWaitTimeout(phone: string, customerId: string, conversationId: string, waitSeconds?: number): Promise<void> {
    if (waitSeconds === undefined) {
      const cfg = await prisma.aiConfig.findFirst({
        where: { purpose: 'chat', isActive: true },
        select: { waitForCustomerMaxSeconds: true },
      });
      waitSeconds = cfg?.waitForCustomerMaxSeconds ?? 10;
    }

    const timeout = setTimeout(() => {
      this.pendingWaits.delete(customerId);
      this.sendWaitFinalReply(phone, customerId, conversationId).catch((error: any) => {
        logger.error('Send wait final reply failed', { error: error.message, customerId, phone });
      });
    }, waitSeconds * 1000);

    this.pendingWaits.set(customerId, timeout);
  }

  private async sendWaitFinalReply(phone: string, customerId: string, conversationId: string): Promise<void> {
    const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conversation) return;

    // Skip if a new wait window was scheduled (another wait_for_customer call replaced this one)
    const context = (conversation.context as any) || {};
    if (context.waitForCustomerUntil && Date.now() < context.waitForCustomerUntil) {
      logger.info('Customer followed up before wait timeout, skipping final reply', { customerId, phone });
      return;
    }

    // Skip if the customer sent a new message after this timer was set
    if (conversation.lastCustomerMessageAt) {
      const waitSetAt = context.waitSetAt ? new Date(context.waitSetAt).getTime() : 0;
      if (conversation.lastCustomerMessageAt.getTime() > waitSetAt) {
        logger.info('Customer sent a new message after wait was set, skipping final reply', { customerId, phone });
        return;
      }
    }

    const messages = (conversation.messages as any[]) || [];
    const history = this.buildHistory(messages);
    const contextLang = (conversation.context as any)?.language;

    logger.info('Generating final reply after wait timeout', { customerId, phone });
    const result = await this.chat.forceFinalReply(customerId, history, contextLang || 'auto');

    if (result.waitForCustomer) {
      logger.warn('forceFinalReply still returned waitForCustomer, ignoring', { customerId, phone });
      return;
    }

    const aiMessages = this.buildAiMessages(result);

    // 先发送到 WhatsApp，成功后再写库，避免数据库里留下未送达的 AI 消息
    let allSent = true;
    if (result.messages && result.messages.length > 0) {
      for (const part of result.messages) {
        const sendResult = await this.sender.sendText(phone, part.content, conversation?.lastCustomerMessageAt || undefined);
        if (!sendResult.sent && !sendResult.testMode) {
          allSent = false;
          logger.warn('Wait final reply not sent', { phone, reason: sendResult.reason });
          break;
        }
      }
    } else if (result.content) {
      const sendResult = await this.sender.sendText(phone, result.content, conversation?.lastCustomerMessageAt || undefined);
      if (!sendResult.sent && !sendResult.testMode) {
        allSent = false;
        logger.warn('Wait final reply not sent', { phone, reason: sendResult.reason });
      }
    }

    if (!allSent) return;

    const updatedMessages = [...messages, ...aiMessages];
    const prevContext2 = (conversation.context as any) || {};
    const orderContext = this.extractOrderContext(result.toolCalls);

    await prisma.conversation.update({
      where: { id: conversationId },
      data: {
        messages: updatedMessages as any,
        lastMessageAt: new Date(),
        status: 'unread',
        context: {
          ...prevContext2,
          ...orderContext,
          aiHandling: !result.requiresHuman,
          requiresHuman: !!result.requiresHuman,
          reason: result.requiresHumanReason || '',
          language: result.language,
          waitForCustomerUntil: undefined,
        },
      },
    });

    const wsService = getWebSocketService();
    if (wsService) {
      wsService.broadcastConversationUpdate(conversationId, {
        status: 'unread',
        aiHandling: !result.requiresHuman,
        requiresHuman: !!result.requiresHuman,
        language: result.language,
      });
      for (const m of aiMessages) {
        wsService.broadcastNewMessage(conversationId, m);
      }
    }
  }

  private async buildMessagePart(
    message: any
  ): Promise<{ type: 'text' | 'voice' | 'image' | 'document'; content?: string; buffer?: Buffer; mimeType?: string; caption?: string; audioUrl?: string; imageUrl?: string } | null> {
    const messageType = message?.type || 'text';

    if (messageType === 'text') {
      const body = message.text?.body;
      if (!body) return null;
      return { type: 'text', content: body };
    }

    if (messageType === 'audio' || messageType === 'voice') {
      const audioId = message.audio?.id || message.voice?.id;
      if (audioId) {
        try {
          const { buffer, mimeType, audioUrl } = await this.media.processWhatsAppAudio(audioId);
          return { type: 'voice', buffer, mimeType, audioUrl };
        } catch (error: any) {
          logger.error('Failed to process WhatsApp audio', { error: error.message, audioId });
          return { type: 'text', content: '[语音消息处理失败]' };
        }
      }
      return { type: 'text', content: '[语音消息]' };
    }

    if (messageType === 'image') {
      const caption = message.image?.caption;
      const imageId = message.image?.id;
      if (imageId) {
        try {
          const { buffer, mimeType, imageUrl } = await this.media.processWhatsAppImage(imageId);
          return { type: 'image', buffer, mimeType, caption, imageUrl };
        } catch (error: any) {
          logger.error('Failed to process WhatsApp image', { error: error.message, imageId });
          return { type: 'text', content: caption ? `[图片] ${caption}` : '[图片]' };
        }
      }
      return { type: 'text', content: caption ? `[图片] ${caption}` : '[图片]' };
    }

    if (messageType === 'document') {
      const filename = message.document?.filename || '[文档]';
      return { type: 'document', content: filename };
    }

    return { type: 'text', content: `[${messageType}消息]` };
  }

  private normalizeCustomerMessageType(messageType: string): 'text' | 'voice' | 'image' {
    if (messageType === 'audio' || messageType === 'voice') return 'voice';
    if (messageType === 'image') return 'image';
    return 'text';
  }

  private buildPartCustomerMessage(part: any, messageId: string, batchSize: number): any {
    return {
      id: messageId || this.generateId(),
      from: 'customer',
      type: this.normalizeCustomerMessageType(part.type),
      content: part.content,
      contentZh: part.contentZh,
      audioUrl: part.audioUrl,
      imageUrl: part.imageUrl,
      timestamp: new Date().toISOString(),
      read: false,
      metadata: { batchSize, confidence: part.confidence },
    };
  }

  private buildCustomerMessageFromPart(part: any, messageId: string, batchSize: number): any {
    const type = this.normalizeCustomerMessageType(part.type);
    let content = part.content || '';
    if (type === 'voice') content = part.content || '[语音消息]';
    if (type === 'image') content = part.caption ? `[图片] ${part.caption}` : '[图片]';
    return {
      id: messageId || this.generateId(),
      from: 'customer',
      type,
      content,
      contentZh: content,
      audioUrl: part.audioUrl,
      imageUrl: part.imageUrl,
      timestamp: new Date().toISOString(),
      read: false,
      metadata: { batchSize },
    };
  }

  private buildCustomerMessage(messageId: string, messageType: string, result: any, batchSize: number): any {
    return {
      id: messageId || this.generateId(),
      from: 'customer',
      type: this.normalizeCustomerMessageType(messageType),
      content: result.originalText || '[消息]',
      contentZh: result.originalTextZh,
      audioUrl: result.audioUrl,
      imageUrl: result.imageUrl,
      audioUrls: Array.isArray(result.audioUrls) ? result.audioUrls : undefined,
      imageUrls: Array.isArray(result.imageUrls) ? result.imageUrls : undefined,
      parts: result.parts,
      timestamp: new Date().toISOString(),
      read: false,
      metadata: { batchSize, confidence: result.confidence },
    };
  }

  private buildAiMessages(result: any): any[] {
    const baseTs = Date.now();
    const meta = {
      intent: result.intent,
      confidence: result.confidence,
      toolCallCount: result.toolCallCount,
      toolCalls: result.toolCalls,
    };
    if (result.messages && result.messages.length > 0) {
      return result.messages.map((m: any, i: number) => ({
        id: this.generateId(),
        from: 'ai',
        content: m.content,
        contentZh: m.contentZh,
        timestamp: new Date(baseTs + i).toISOString(),
        metadata: {
          ...meta,
          partIndex: i,
        },
      }));
    }
    return [{
      id: this.generateId(),
      from: 'ai',
      content: result.content,
      contentZh: result.contentZh,
      timestamp: new Date().toISOString(),
      metadata: meta,
    }];
  }

  private buildHistory(messages: any[]): any[] {
    if (!Array.isArray(messages)) return [];
    return messages
      .filter((m) => (m.from === 'customer' || m.from === 'ai' || m.from === 'agent') && (m.content || m.contentZh || m.parts?.length))
      .slice(-20)
      .map((m) => {
        let content = m.customerContent || m.content || m.contentZh || '';
        if (m.parts && m.parts.length > 0) {
          content = m.parts
            .map((p: any) => {
              if (p.type === 'text') return p.content;
              if (p.type === 'voice') return `[voice] ${p.content || ''}`;
              if (p.type === 'image') {
                const caption = p.caption ? `[caption: ${p.caption}] ` : '';
                return `[image] ${caption}${p.content || ''}`;
              }
              if (p.type === 'document') return `[document] ${p.content || ''}`;
              return p.content || '';
            })
            .join('\n');
        }
        return {
          role: m.from === 'customer' ? 'user' : 'assistant',
          content,
        };
      });
  }
}

export const whatsAppQueue = new WhatsAppQueue();
