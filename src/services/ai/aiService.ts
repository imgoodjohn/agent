import OpenAI from 'openai';
import prisma from '../../config/database';
import { logger } from '../../utils/logger';
import { detectTextLanguage } from '../knowledgeBase.service';

interface AIConfig {
  provider: 'openai' | 'custom';
  apiUrl?: string;
  apiKey?: string;
  modelName: string;
  audioModel?: string;
  imageModel?: string;
  temperature: number;
  maxTokens: number;
  confidenceThreshold: number;
  waitForCustomerMaxSeconds: number;
  agentMode: 'unified' | 'separate';
  userPrompt?: string;
}

interface Message {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null | any;
  tool_calls?: any[];
  tool_call_id?: string;
}

interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

interface ChatResponse {
  content: string;
  tool_calls?: ToolCall[];
}

export class AIService {
  private static cache = new Map<string, AIConfig>();
  private static cacheTimestamp = new Map<string, number>();
  private static readonly CACHE_TTL_MS = 5000;

  constructor(private purpose: 'chat' | 'translation' | 'voice' | 'image' | 'embedding' = 'chat') {}

  // 强制刷新当前 purpose 的配置缓存
  invalidateConfig() {
    AIService.cache.delete(this.purpose);
    AIService.cacheTimestamp.delete(this.purpose);
  }

  // 强制刷新所有用途的配置缓存
  static invalidateAll() {
    AIService.cache.clear();
    AIService.cacheTimestamp.clear();
  }

  // 获取 AI 配置（后台数据库配置优先，兼容旧环境变量字段）
  // 如果当前 purpose 没有独立配置，自动回退到 chat 配置，实现业务互相搭配
  async getConfig(): Promise<AIConfig> {
    const now = Date.now();
    const cached = AIService.cache.get(this.purpose);
    const cachedAt = AIService.cacheTimestamp.get(this.purpose);
    if (cached && cachedAt && now - cachedAt < AIService.CACHE_TTL_MS) {
      return cached;
    }

    let dbConfig = await prisma.aiConfig.findFirst({
      where: {
        isActive: true,
        purpose: this.purpose,
      },
    });

    // 语音/图像/翻译等未单独配置时，回退到业务回复（chat）配置
    if (!dbConfig && this.purpose !== 'chat') {
      dbConfig = await prisma.aiConfig.findFirst({
        where: {
          isActive: true,
          purpose: 'chat',
        },
      });
    }

    const isCustom = (dbConfig?.provider || 'openai') === 'custom' || !!dbConfig?.customEndpoint;

    const apiKey = dbConfig?.apiKey || dbConfig?.openaiApiKey || process.env.OPENAI_API_KEY || undefined;
    const apiUrl = dbConfig?.apiUrl || dbConfig?.customEndpoint || process.env.OPENAI_BASE_URL || undefined;
    const modelName = dbConfig?.modelName || dbConfig?.openaiModel || process.env.OPENAI_MODEL || 'gpt-4';
    const audioModel = dbConfig?.audioModel || process.env.OPENAI_AUDIO_MODEL || 'whisper-1';
    const imageModel = dbConfig?.imageModel || process.env.OPENAI_IMAGE_MODEL || modelName;

    const config: AIConfig = {
      provider: isCustom ? 'custom' : 'openai',
      apiUrl,
      apiKey,
      modelName,
      audioModel,
      imageModel,
      temperature: dbConfig?.temperature?.toNumber() ?? 0.7,
      maxTokens: dbConfig?.maxTokens ?? 1000,
      confidenceThreshold: dbConfig?.confidenceThreshold?.toNumber() ?? 0.7,
      waitForCustomerMaxSeconds: dbConfig?.waitForCustomerMaxSeconds ?? 10,
      agentMode: (dbConfig?.agentMode as 'unified' | 'separate') || 'unified',
      userPrompt: dbConfig?.userPrompt || undefined,
    };

    AIService.cache.set(this.purpose, config);
    AIService.cacheTimestamp.set(this.purpose, now);
    return config;
  }

  // 始终使用 chat 配置的客户端（给 detect/translate 等 chat-completion 任务用）
  private async getChatConfig(): Promise<AIConfig> {
    const now = Date.now();
    const cached = AIService.cache.get('chat');
    const cachedAt = AIService.cacheTimestamp.get('chat');
    if (cached && cachedAt && now - cachedAt < AIService.CACHE_TTL_MS) {
      return cached;
    }

    const dbConfig = await prisma.aiConfig.findFirst({
      where: { isActive: true, purpose: 'chat' },
    });

    const isCustom = (dbConfig?.provider || 'openai') === 'custom' || !!dbConfig?.customEndpoint;
    const apiKey = dbConfig?.apiKey || dbConfig?.openaiApiKey || process.env.OPENAI_API_KEY || undefined;
    const apiUrl = dbConfig?.apiUrl || dbConfig?.customEndpoint || process.env.OPENAI_BASE_URL || undefined;
    const modelName = dbConfig?.modelName || dbConfig?.openaiModel || process.env.OPENAI_MODEL || 'gpt-4';
    const audioModel = dbConfig?.audioModel || process.env.OPENAI_AUDIO_MODEL || 'whisper-1';
    const imageModel = dbConfig?.imageModel || process.env.OPENAI_IMAGE_MODEL || modelName;

    const config: AIConfig = {
      provider: isCustom ? 'custom' : 'openai',
      apiUrl,
      apiKey,
      modelName,
      audioModel,
      imageModel,
      temperature: dbConfig?.temperature?.toNumber() ?? 0.7,
      maxTokens: dbConfig?.maxTokens ?? 1000,
      confidenceThreshold: dbConfig?.confidenceThreshold?.toNumber() ?? 0.7,
      waitForCustomerMaxSeconds: dbConfig?.waitForCustomerMaxSeconds ?? 10,
      agentMode: (dbConfig?.agentMode as 'unified' | 'separate') || 'unified',
      userPrompt: dbConfig?.userPrompt || undefined,
    };

    AIService.cache.set('chat', config);
    AIService.cacheTimestamp.set('chat', now);
    return config;
  }

  private async getChatClient(): Promise<OpenAI> {
    const config = await this.getChatConfig();
    if (!config.apiKey) {
      throw new Error('AI API key is not configured');
    }
    return new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.apiUrl,
      timeout: 60000,
      maxRetries: 2,
    });
  }

  // 检查当前 purpose 是否有独立配置（不考虑回退到 chat）
  async hasDedicatedConfig(): Promise<boolean> {
    const config = await prisma.aiConfig.findFirst({
      where: {
        isActive: true,
        purpose: this.purpose,
      },
    });
    return !!config && (!!config.modelName || !!config.openaiModel) && (!!config.apiKey || !!config.openaiApiKey || !!process.env.OPENAI_API_KEY);
  }

  private async getClient(): Promise<OpenAI> {
    const config = await this.getConfig();
    if (!config.apiKey) {
      throw new Error('AI API key is not configured');
    }
    return new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.apiUrl,
      timeout: 60000,
      maxRetries: 2,
    });
  }

  // 统一调用接口（OpenAI SDK / 自定义 OpenAI-compatible 端点）
  async chat(messages: Message[], tools?: any[]): Promise<ChatResponse> {
    const config = await this.getConfig();
    const client = await this.getClient();

    logger.debug('AI chat request', {
      provider: config.provider,
      model: config.modelName,
      messageCount: messages.length,
      hasTools: !!tools,
    });

    const startTime = Date.now();

    const completion = await client.chat.completions.create({
      model: config.modelName,
      messages: messages as any,
      tools,
      tool_choice: tools ? 'auto' : undefined,
      temperature: config.temperature,
      max_tokens: config.maxTokens,
    });

    const message = completion.choices[0].message;
    const duration = Date.now() - startTime;
    const usage = (completion as any).usage || {};
    const cachedTokens =
      usage?.prompt_tokens_details?.cached_tokens ??
      usage?.prompt_cache_hit_tokens ??
      0;

    logger.info('AI chat completed', {
      provider: config.provider,
      duration: `${duration}ms`,
      hasToolCalls: !!message.tool_calls,
      promptTokens: usage?.prompt_tokens,
      cachedTokens,
      completionTokens: usage?.completion_tokens,
    });

    return {
      content: message.content || '',
      tool_calls: message.tool_calls as ToolCall[] | undefined,
    };
  }

  // 检测语言（始终使用 chat 模型，避免 embedding 配置误用）
  async detectLanguage(text: string): Promise<string> {
    const client = await this.getChatClient();

    const completion = await client.chat.completions.create({
      model: (await this.getChatConfig()).modelName,
      messages: [
        {
          role: 'system',
          content:
            'You are a language detection assistant. Respond with ONLY the ISO 639-1 language code (e.g., "en", "zh", "ar", "es"). No explanation.',
        },
        {
          role: 'user',
          content: `Detect the language of this text: "${text.replace(/"/g, '')}"`,
        },
      ] as any,
      temperature: 0,
      max_tokens: 10,
    });

    const lang = (completion.choices[0].message.content || 'en').trim().toLowerCase();

    const validLangs = new Set(['en', 'zh', 'ar', 'es', 'fr', 'de', 'ja', 'ko', 'pt', 'ru', 'it', 'nl', 'tr', 'pl', 'sv', 'no', 'da', 'fi', 'hi', 'th', 'vi', 'id', 'ms', 'el', 'he', 'sq', 'az', 'bn', 'bg', 'ceb', 'hr', 'cs', 'et', 'fa', 'ha', 'haw', 'hu', 'is', 'kk', 'ky', 'la', 'lv', 'lt', 'mk', 'mn', 'ne', 'ps', 'tpi', 'ro', 'sr', 'sk', 'sl', 'so', 'sw', 'tl', 'uk', 'ur', 'uz', 'cy']);
    return validLangs.has(lang) ? lang : 'en';
  }

  // 语音转文字 (Whisper / 可配置 audio model)
  async voiceToText(audioBuffer: Buffer, mimeType: string): Promise<{
    text: string;
    confidence: number;
    language: string;
  }> {
    const client = await this.getClient();
    const config = await this.getConfig();

    const file = new File([audioBuffer], 'audio.ogg', { type: mimeType });

    const transcription = await client.audio.transcriptions.create({
      file: file as any,
      model: config.audioModel || 'whisper-1',
      response_format: 'verbose_json',
    });

    const data = transcription as any;
    const text = data.text || '';
    const language = data.language || 'unknown';
    const segments = data.segments || [];
    const avgConfidence =
      segments.length > 0
        ? segments.reduce((sum: number, seg: any) => sum + (seg.no_speech_prob || 0), 0) / segments.length
        : 0.15;
    const confidence = 1 - avgConfidence;

    return { text, confidence, language };
  }

  // 翻译文本（始终使用 chat 模型，避免 embedding 配置误用）
  async translateText(text: string, targetLanguage: string): Promise<{
    translatedText: string;
    confidence: number;
  }> {
    if (targetLanguage === 'zh' && /^[\u4e00-\u9fa5]/.test(text)) {
      return { translatedText: text, confidence: 0.95 };
    }

    const client = await this.getChatClient();

    const completion = await client.chat.completions.create({
      model: (await this.getChatConfig()).modelName,
      messages: [
        {
          role: 'system',
          content: `You are a professional translator. Translate the following text to ${targetLanguage}.
IMPORTANT:
1. Return ONLY a JSON object with this exact structure: {"translation": "your translation here", "confidence": 0.0-1.0}
2. The translation should be natural, fluent, and culturally appropriate.
3. For standard scenarios (product info, addresses, appointments), confidence should be 0.85-1.0.
4. For complex sentences or idioms, confidence should be 0.6-0.8.
5. If the text is unclear or ambiguous, confidence should be below 0.6.`,
        },
        {
          role: 'user',
          content: `Translate to ${targetLanguage}: "${text.replace(/"/g, '')}"`,
        },
      ] as any,
      temperature: 0.3,
      max_tokens: 1000,
      response_format: { type: 'json_object' },
    });

    try {
      let raw = (completion.choices[0].message.content || '{}').trim();
      // 去除可能的 markdown 代码块
      raw = raw.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
      const parsed = JSON.parse(raw);
      return {
        translatedText: parsed.translation || text,
        confidence: parsed.confidence || 0.7,
      };
    } catch (error: any) {
      logger.error('Translation parse failed', { error: error.message, text, targetLanguage });
      return { translatedText: text, confidence: 0.3 };
    }
  }

  // 批量翻译文本
  async translateBatch(
    texts: string[],
    targetLanguage: string
  ): Promise<Array<{ translatedText: string; confidence: number }>> {
    return Promise.all(texts.map((text) => this.translateText(text, targetLanguage)));
  }

  // 图片描述（多模态 vision）
  async describeImage(
    imageBuffer: Buffer,
    mimeType: string,
    prompt = 'Describe this image in detail. If there is a product, identify the product and any visible brand/model.',
    systemPrompt?: string
  ): Promise<{ description: string; language: string; confidence: number }> {
    const client = await this.getClient();
    const config = await this.getConfig();

    const base64 = imageBuffer.toString('base64');
    const dataUrl = `data:${mimeType};base64,${base64}`;

    const completion = await client.chat.completions.create({
      model: config.imageModel || config.modelName,
      messages: [
        {
          role: 'system',
          content:
            systemPrompt ||
            'You are a product image caption assistant. Describe the image concisely and output only the description text. Do not include markdown or JSON.',
        },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: dataUrl } },
            { type: 'text', text: prompt },
          ] as any,
        },
      ] as any,
      temperature: 0.3,
      max_tokens: 500,
    });

    const description = (completion.choices[0].message.content || '').trim();
    const language = detectTextLanguage(description);

    // vision 模型本身不返回置信度；默认 0.9，若返回空或极短则降低
    const confidence = description.length > 10 ? 0.9 : description.length > 0 ? 0.6 : 0.3;

    return { description, language, confidence };
  }

  // 生成文本向量（用于 RAG 检索），优先使用 embedding 专属配置
  async createEmbedding(text: string): Promise<number[]> {
    const hasDedicated = await this.hasDedicatedConfig();
    const config = await this.getConfig();
    const client = await this.getClient();
    const model = hasDedicated
      ? (config.modelName || process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small')
      : (process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small');
    const response = await client.embeddings.create({
      model,
      input: text,
    });
    return response.data[0].embedding;
  }
}
