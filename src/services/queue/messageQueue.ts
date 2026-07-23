/**
 * 消息队列服务 - 用于高并发场景下的异步消息处理
 *
 * 功能：
 * 1. 异步处理WhatsApp消息，避免阻塞主线程
 * 2. 支持消息优先级队列
 * 3. 错误重试机制
 * 4. 性能监控和日志记录
 */

import { logger } from '../../utils/logger';

interface QueueMessage {
  id: string;
  type: 'whatsapp' | 'ai_response' | 'notification';
  priority: number; // 0-5, 5为最高优先级
  data: any;
  retryCount: number;
  createdAt: Date;
}

class MessageQueue {
  private queue: QueueMessage[] = [];
  private processing = false;
  private maxRetries = 3;
  private concurrency = 5; // 并发处理数量
  private currentProcessing = 0;
  private stats = {
    processed: 0,
    failed: 0,
    avgProcessingTime: 0,
  };

  /**
   * 添加消息到队列
   */
  public async enqueue(
    type: QueueMessage['type'],
    data: any,
    priority: number = 0
  ): Promise<string> {
    const message: QueueMessage = {
      id: this.generateId(),
      type,
      priority,
      data,
      retryCount: 0,
      createdAt: new Date(),
    };

    // 按优先级插入队列
    const insertIndex = this.queue.findIndex(m => m.priority < priority);
    if (insertIndex === -1) {
      this.queue.push(message);
    } else {
      this.queue.splice(insertIndex, 0, message);
    }

    logger.debug('Message enqueued', {
      messageId: message.id,
      type: message.type,
      priority: message.priority,
      queueLength: this.queue.length,
    });

    // 启动处理
    this.processQueue();

    return message.id;
  }

  /**
   * 处理队列消息
   */
  private async processQueue(): Promise<void> {
    if (this.processing || this.currentProcessing >= this.concurrency) {
      return;
    }

    this.processing = true;

    while (this.queue.length > 0 && this.currentProcessing < this.concurrency) {
      const message = this.queue.shift();
      if (!message) continue;

      this.currentProcessing++;
      this.processMessage(message)
        .finally(() => {
          this.currentProcessing--;
          // 继续处理下一条
          if (this.queue.length > 0) {
            this.processQueue();
          }
        });
    }

    this.processing = false;
  }

  /**
   * 处理单条消息
   */
  private async processMessage(message: QueueMessage): Promise<void> {
    const startTime = Date.now();

    try {
      logger.info('Processing message', {
        messageId: message.id,
        type: message.type,
        retryCount: message.retryCount,
      });

      // 根据消息类型调用不同的处理器
      switch (message.type) {
        case 'whatsapp':
          await this.processWhatsAppMessage(message.data);
          break;
        case 'ai_response':
          await this.processAIResponse(message.data);
          break;
        case 'notification':
          await this.processNotification(message.data);
          break;
        default:
          throw new Error(`Unknown message type: ${message.type}`);
      }

      // 更新统计信息
      this.stats.processed++;
      const processingTime = Date.now() - startTime;
      this.stats.avgProcessingTime =
        (this.stats.avgProcessingTime * (this.stats.processed - 1) + processingTime) /
        this.stats.processed;

      logger.info('Message processed successfully', {
        messageId: message.id,
        processingTime,
      });
    } catch (error: any) {
      logger.error('Message processing failed', {
        messageId: message.id,
        error: error.message,
        retryCount: message.retryCount,
      });

      // 重试逻辑
      if (message.retryCount < this.maxRetries) {
        message.retryCount++;
        // 延迟重试（指数退避）
        const delay = Math.pow(2, message.retryCount) * 1000;
        setTimeout(() => {
          this.queue.push(message);
          this.processQueue();
        }, delay);
      } else {
        this.stats.failed++;
        logger.error('Message failed after max retries', {
          messageId: message.id,
          maxRetries: this.maxRetries,
        });
      }
    }
  }

  /**
   * 处理WhatsApp消息
   */
  private async processWhatsAppMessage(_data: any): Promise<void> {
    // 实际处理逻辑（这里简化处理）
    // 在实际应用中会调用具体的WhatsApp处理服务
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  /**
   * 处理AI响应
   */
  private async processAIResponse(_data: any): Promise<void> {
    // 实际处理逻辑
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  /**
   * 处理通知
   */
  private async processNotification(_data: any): Promise<void> {
    // 实际处理逻辑
    await new Promise(resolve => setTimeout(resolve, 50));
  }

  /**
   * 获取队列统计信息
   */
  public getStats() {
    return {
      ...this.stats,
      queueLength: this.queue.length,
      currentProcessing: this.currentProcessing,
    };
  }

  /**
   * 清空队列
   */
  public clear(): void {
    this.queue = [];
    logger.info('Message queue cleared');
  }

  /**
   * 生成唯一ID
   */
  private generateId(): string {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }
}

// 单例导出
export const messageQueue = new MessageQueue();
