import { AIService } from './aiService';
import { ToolExecutor } from './toolExecutor';
import { logger } from '../../utils/logger';
import prisma from '../../config/database';
import { WhatsAppMediaService } from '../whatsapp/mediaService';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: any[];
  tool_call_id?: string;
}

interface ChatResult {
  content: string; // 原始语言回复
  contentZh?: string; // 中文翻译
  language: string; // 检测到的语言
  intent?: string;
  confidence?: number;
  transcriptionConfidence?: number; // 语音转文字置信度
  suggestedTags?: string[];
  requiresHuman?: boolean;
  requiresHumanReason?: string; // 转人工原因：low_confidence|complex_issue|complaint|other
  toolCallCount?: number;
  audioUrl?: string; // 客服听语音消息的URL
  structuredOutput?: { // LLM结构化输出
    originalText: string;
    chineseTranslation?: string;
    toolCalls?: any[];
    metadata?: any;
  };
}

// Tool 定义
const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'search_products',
      description: 'Search for products by name, SKU, or description',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query',
          },
          category: {
            type: 'string',
            description: 'Product category filter (optional)',
          },
          limit: {
            type: 'number',
            description: 'Maximum number of results (default: 10)',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'check_order_status',
      description: 'Check order status by order ID or customer phone number',
      parameters: {
        type: 'object',
        properties: {
          orderId: {
            type: 'string',
            description: 'Order ID',
          },
          phoneNumber: {
            type: 'string',
            description: 'Customer phone number',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_knowledge_base',
      description: 'Search knowledge base for articles and FAQ',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query',
          },
          category: {
            type: 'string',
            description: 'Article category filter (optional)',
          },
          limit: {
            type: 'number',
            description: 'Maximum number of results (default: 5)',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_order',
      description: 'Create a new order for the customer',
      parameters: {
        type: 'object',
        properties: {
          customerId: {
            type: 'string',
            description: 'Customer ID',
          },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                productId: { type: 'string' },
                quantity: { type: 'number' },
              },
              required: ['productId', 'quantity'],
            },
            description: 'Order items',
          },
          shippingAddress: {
            type: 'object',
            description: 'Shipping address (optional)',
          },
          notes: {
            type: 'string',
            description: 'Order notes (optional)',
          },
        },
        required: ['customerId', 'items'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_customer_tag',
      description: 'Add a tag to customer profile',
      parameters: {
        type: 'object',
        properties: {
          customerId: {
            type: 'string',
            description: 'Customer ID',
          },
          tag: {
            type: 'string',
            description: 'Tag to add',
          },
        },
        required: ['customerId', 'tag'],
      },
    },
  },
];

export class ChatService {
  private aiService: AIService;
  private toolExecutor: ToolExecutor;
  private mediaService: WhatsAppMediaService;
  private maxIterations = 5;

  constructor() {
    this.aiService = new AIService('chat');
    this.toolExecutor = new ToolExecutor();
    this.mediaService = new WhatsAppMediaService();
  }

  // 构建系统提示
  private async buildSystemPrompt(customerId: string, language: string): Promise<string> {
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      include: {
        ordersExtended: {
          take: 5,
          orderBy: { createdAt: 'desc' },
          include: {
            items: {
              include: {
                product: {
                  select: { category: true },
                },
              },
            },
          },
        },
      },
    });

    // 获取所有可用的标签（从Tag表和现有客户标签中）
    const [systemTags, existingCustomerTags] = await Promise.all([
      prisma.tag.findMany({ select: { name: true, description: true } }),
      prisma.customer.findMany({ select: { tags: true } }),
    ]);

    // 合并所有标签
    const allTags = [
      ...new Set([
        ...systemTags.map(t => t.name),
        ...existingCustomerTags.flatMap(c => c.tags || []),
      ]),
    ];

    const tagDescriptions = systemTags
      .map(t => `  - ${t.name}: ${t.description || 'No description'}`)
      .join('\n');

    // 获取客户最近关注的产品类型（用于上下文）
    const recentCategories = [
      ...new Set(
        customer?.ordersExtended
          .flatMap(o => o.items.map(i => i.product.category))
          .filter(Boolean) || []
      ),
    ].slice(0, 3);

    const customerInfo = customer
      ? `Customer Info:
- Customer ID: ${customer.id}
- Phone: ${customer.phoneNumber}
- Name: ${customer.name || 'Unknown'}
- Email: ${customer.email || 'Unknown'}
- Current Tags: ${(customer.tags || []).join(', ') || 'None'}
- Recent Orders: ${customer.ordersExtended?.length || 0}
- Recent Product Interests: ${recentCategories.join(', ') || 'None'}`
      : '';

    return `You are a professional customer service assistant for an e-commerce company.

${customerInfo}

AVAILABLE TAGS (you can suggest these tags for customer classification):
${tagDescriptions || allTags.join(', ')}

CRITICAL INSTRUCTIONS:
1. ALWAYS respond in the customer's language (${language}).
2. Your response MUST be in JSON format with the following structure:
{
  "message": "your response in ${language}",
  "message_zh": "Chinese translation of your response (for customer service staff display only)",
  "intent": "question|purchase|complaint|inquiry|other",
  "confidence": 0.0-1.0,
  "suggested_tags": ["tag1", "tag2"],
  "requires_human": false,
  "requires_human_reason": "low_confidence|complex_issue|complaint|other"
}
3. You have access to the customer's ID (${customer?.id}). When customer asks for their ID or account information, you can provide it.
4. Use tools to search products, check orders, and access knowledge base.
5. When searching products, consider the customer's recent product interests: ${recentCategories.join(', ')}.
6. Support multi-keyword search (e.g., "red cotton shirt" searches for all three keywords).
7. Be helpful, professional, and concise.
8. Set "requires_human" to true in these cases:
   - Confidence < threshold (system will check automatically)
   - Complex issues you cannot resolve
   - Customer complaints requiring human empathy
   - Refund/return requests
   - Any situation requiring human judgment
9. When setting "requires_human" to true, ALWAYS provide "requires_human_reason".
10. Suggest relevant tags from the AVAILABLE TAGS list based on customer behavior and intent.
11. You can use add_customer_tag tool to tag customers in real-time.

Available tools:
- search_products: Find products by multiple keywords, considers recent interests
- check_order_status: Check order status
- search_knowledge_base: Search FAQ and articles
- create_order: Create new order (only when customer confirms)
- add_customer_tag: Add tag to customer profile (use tags from AVAILABLE TAGS)

IMPORTANT: The "message" field MUST be in ${language}, and "message_zh" MUST be the Chinese translation.`;
  }

  // Tool Call Loop
  async chat(
    customerId: string,
    userMessage: string,
    conversationHistory: ChatMessage[] = [],
    manualLanguage?: string // 支持手动指定语言
  ): Promise<ChatResult> {
    const startTime = Date.now();

    // 检测语言（如果未手动指定）
    const language = manualLanguage || await this.aiService.detectLanguage(userMessage);
    logger.info('Language detected/specified', { language, customerId, manual: !!manualLanguage });

    // 获取客户最近的产品类型标签（用于搜索上下文）
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      include: {
        ordersExtended: {
          take: 5,
          orderBy: { createdAt: 'desc' },
          include: {
            items: {
              include: {
                product: {
                  select: { category: true },
                },
              },
            },
          },
        },
      },
    });

    const contextTags = [
      ...new Set(
        customer?.ordersExtended
          .flatMap(o => o.items.map(i => i.product.category))
          .filter(Boolean) || []
      ),
    ].slice(0, 3); // 最近3个类别作为上下文

    // 构建消息历史
    const systemPrompt = await this.buildSystemPrompt(customerId, language);
    const messages: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...conversationHistory,
      { role: 'user', content: userMessage },
    ];

    let iteration = 0;
    let response = await this.aiService.chat(messages, TOOLS);

    // Tool Call Loop
    while (response.tool_calls && iteration < this.maxIterations) {
      iteration++;
      logger.info('Tool call iteration', { iteration, toolCount: response.tool_calls.length });

      // 添加 AI 响应到历史
      messages.push({
        role: 'assistant',
        content: response.content || null,
        tool_calls: response.tool_calls,
      });

      // 执行所有 tool calls
      for (const toolCall of response.tool_calls) {
        const toolName = toolCall.function.name;
        let toolParams = JSON.parse(toolCall.function.arguments);

        // 如果是商品搜索，注入上下文标签
        if (toolName === 'search_products' && contextTags.length > 0) {
          toolParams = { ...toolParams, contextTags };
        }

        logger.debug('Executing tool', { toolName, params: toolParams });

        const result = await this.toolExecutor.execute(toolName, toolParams);

        // 添加工具结果到历史
        messages.push({
          role: 'tool',
          content: JSON.stringify(result),
          tool_call_id: toolCall.id,
        });
      }

      // 继续对话
      response = await this.aiService.chat(messages, TOOLS);
    }

    if (iteration >= this.maxIterations) {
      logger.warn('Max tool call iterations reached', { customerId });
    }

    const duration = Date.now() - startTime;
    logger.info('Chat completed', { duration: `${duration}ms`, iterations: iteration, language });

    // 解析 LLM 返回的 JSON 结构（包含双语输出）
    let parsedResponse: any = {};
    try {
      if (response.content.trim().startsWith('{')) {
        parsedResponse = JSON.parse(response.content.trim());
      } else {
        // 如果不是 JSON，构造默认结构
        parsedResponse = {
          message: response.content,
          message_zh: response.content, // 无法翻译，返回原文
          confidence: 0.5,
          requires_human: true,
        };
      }
    } catch (error) {
      logger.error('Failed to parse LLM response as JSON', { error, content: response.content });
      parsedResponse = {
        message: response.content,
        message_zh: response.content,
        confidence: 0.5,
        requires_human: true,
      };
    }

    // 获取置信度阈值配置
    const config = await this.aiService.getConfig();
    const confidenceThreshold = config.confidenceThreshold || 0.7;

    // 检查置信度，低于阈值自动标记人工接管
    let requiresHuman = parsedResponse.requires_human || false;
    let requiresHumanReason = parsedResponse.requires_human_reason || '';

    // 如果置信度低于阈值，自动标记为需要人工
    if (parsedResponse.confidence && parsedResponse.confidence < confidenceThreshold) {
      requiresHuman = true;
      if (!requiresHumanReason) {
        requiresHumanReason = 'low_confidence';
      }
    }

    if (requiresHuman) {
      logger.warn('Requires human intervention', {
        reason: requiresHumanReason,
        confidence: parsedResponse.confidence,
        threshold: confidenceThreshold,
        customerId,
      });
    }

    return {
      content: parsedResponse.message || response.content,
      contentZh: parsedResponse.message_zh || parsedResponse.message,
      language,
      intent: parsedResponse.intent,
      confidence: parsedResponse.confidence,
      suggestedTags: parsedResponse.suggested_tags,
      requiresHuman,
      requiresHumanReason,
      toolCallCount: iteration,
      structuredOutput: {
        originalText: parsedResponse.message || response.content,
        chineseTranslation: parsedResponse.message_zh,
        toolCalls: response.tool_calls,
        metadata: {
          contextTags,
          iterations: iteration,
          duration,
          confidenceThreshold,
        },
      },
    };
  }

  // 处理语音消息（从 WhatsApp webhook）
  async handleVoiceMessageFromWebhook(
    customerId: string,
    mediaId: string,
    conversationHistory: ChatMessage[] = [],
    manualLanguage?: string
  ): Promise<ChatResult> {
    logger.info('Processing voice message from WhatsApp', { customerId, mediaId });

    try {
      // 从 WhatsApp 下载音频
      const { buffer, mimeType, audioUrl } = await this.mediaService.processWhatsAppAudio(mediaId);

      // 语音转文字（返回文本、置信度、语言）
      const { text, confidence: transcriptionConfidence, language: detectedLanguage } =
        await this.aiService.voiceToText(buffer, mimeType);

      const language = manualLanguage || detectedLanguage;

      logger.info('Voice transcribed', {
        customerId,
        textLength: text.length,
        transcriptionConfidence,
        language
      });

      // 获取置信度阈值配置
      const config = await this.aiService.getConfig();
      const confidenceThreshold = config.confidenceThreshold || 0.7;

      // 如果语音转文字置信度过低，标记需要人工
      if (transcriptionConfidence < confidenceThreshold) {
        logger.warn('Low transcription confidence', {
          confidence: transcriptionConfidence,
          threshold: confidenceThreshold,
          customerId,
        });

        return {
          content: text,
          contentZh: '[转录置信度过低，建议人工处理]',
          language,
          transcriptionConfidence,
          confidence: transcriptionConfidence,
          requiresHuman: true,
          audioUrl,
        };
      }

      // 处理文本消息（LLM 会自动生成中文翻译）
      const result = await this.chat(customerId, text, conversationHistory, language);

      // 添加语音相关信息
      result.audioUrl = audioUrl;
      result.transcriptionConfidence = transcriptionConfidence;

      // 如果转录或回复任一置信度低，标记人工
      if (result.requiresHuman || transcriptionConfidence < confidenceThreshold) {
        result.requiresHuman = true;
      }

      return result;
    } catch (error: any) {
      logger.error('Voice message processing failed', { error: error.message, mediaId });
      throw error;
    }
  }

  // 处理语音消息（直接上传音频文件）
  async handleVoiceMessage(
    customerId: string,
    audioBuffer: Buffer,
    mimeType: string,
    conversationHistory: ChatMessage[] = [],
    manualLanguage?: string
  ): Promise<ChatResult> {
    logger.info('Processing voice message', { customerId, mimeType });

    // 语音转文字（返回文本、置信度、语言）
    const { text, confidence: transcriptionConfidence, language: detectedLanguage } =
      await this.aiService.voiceToText(audioBuffer, mimeType);

    const language = manualLanguage || detectedLanguage;

    logger.info('Voice transcribed', {
      customerId,
      textLength: text.length,
      transcriptionConfidence,
      language
    });

    // 获取置信度阈值配置
    const config = await this.aiService.getConfig();
    const confidenceThreshold = config.confidenceThreshold || 0.7;

    // 如果语音转文字置信度过低，标记需要人工
    if (transcriptionConfidence < confidenceThreshold) {
      logger.warn('Low transcription confidence', {
        confidence: transcriptionConfidence,
        threshold: confidenceThreshold,
        customerId,
      });

      return {
        content: text,
        contentZh: '[转录置信度过低，建议人工处理]',
        language,
        transcriptionConfidence,
        confidence: transcriptionConfidence,
        requiresHuman: true,
      };
    }

    // 处理文本消息（LLM 会自动生成中文翻译）
    const result = await this.chat(customerId, text, conversationHistory, language);

    // 添加转录置信度
    result.transcriptionConfidence = transcriptionConfidence;

    // 如果转录或回复任一置信度低，标记人工
    if (result.requiresHuman || transcriptionConfidence < confidenceThreshold) {
      result.requiresHuman = true;
    }

    return result;
  }
}
