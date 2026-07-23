import OpenAI from 'openai';
import prisma from '../../config/database';
import { logger } from '../../utils/logger';

interface AIConfig {
  provider: 'openai' | 'custom';
  apiUrl?: string;
  apiKey?: string;
  modelName: string;
  temperature: number;
  maxTokens: number;
  confidenceThreshold: number;
}

interface Message {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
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
  private config: AIConfig | null = null;

  constructor(private purpose: 'chat' | 'translation' | 'voice' = 'chat') {}

  // 获取 AI 配置（后台数据库配置优先，兼容旧环境变量字段）
  async getConfig(): Promise<AIConfig> {
    if (this.config) {
      return this.config;
    }

    const dbConfig = await prisma.aiConfig.findFirst({
      where: {
        isActive: true,
        purpose: this.purpose,
      },
    });

    const isCustom = (dbConfig?.provider || 'openai') === 'custom' || !!dbConfig?.customEndpoint;

    const apiKey = dbConfig?.apiKey || dbConfig?.openaiApiKey || process.env.OPENAI_API_KEY || undefined;
    const apiUrl = dbConfig?.apiUrl || dbConfig?.customEndpoint || process.env.OPENAI_BASE_URL || undefined;
    const modelName = dbConfig?.modelName || dbConfig?.openaiModel || process.env.OPENAI_MODEL || 'gpt-4';

    this.config = {
      provider: isCustom ? 'custom' : 'openai',
      apiUrl,
      apiKey,
      modelName,
      temperature: dbConfig?.temperature?.toNumber() ?? 0.7,
      maxTokens: dbConfig?.maxTokens ?? 1000,
      confidenceThreshold: dbConfig?.confidenceThreshold?.toNumber() ?? 0.7,
    };

    return this.config;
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

  // 统一调用接口（OpenAI SDK / 自定义 OpenAI 兼容端点）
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

    logger.info('AI chat completed', {
      provider: config.provider,
      duration: `${duration}ms`,
      hasToolCalls: !!message.tool_calls,
    });

    return {
      content: message.content || '',
      tool_calls: message.tool_calls as ToolCall[] | undefined,
    };
  }

  // 检测语言
  async detectLanguage(text: string): Promise<string> {
    const client = await this.getClient();

    const completion = await client.chat.completions.create({
      model: (await this.getConfig()).modelName,
      messages: [
        {
          role: 'system',
          content:
            'You are a language detection assistant. Respond with ONLY the ISO 639-1 language code (e.g., "en", "zh", "ar", "es"). No explanation.',
        },
        {
          role: 'user',
          content: `Detect the language of this text: "${text}"`,
        },
      ] as any,
      temperature: 0,
      max_tokens: 10,
    });

    const lang = (completion.choices[0].message.content || 'en').trim().toLowerCase();

    const validLangs = ['en', 'zh', 'ar', 'es', 'fr', 'de', 'ja', 'ko', 'pt', 'ru'];
    return validLangs.includes(lang) ? lang : 'en';
  }

  // 语音转文字 (Whisper)
  async voiceToText(audioBuffer: Buffer, mimeType: string): Promise<{
    text: string;
    confidence: number;
    language: string;
  }> {
    const client = await this.getClient();

    const file = new File([audioBuffer], 'audio.ogg', { type: mimeType });

    const transcription = await client.audio.transcriptions.create({
      file: file as any,
      model: 'whisper-1',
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

  // 翻译文本（客服中文 -> 客户语言）
  async translateText(text: string, targetLanguage: string): Promise<{
    translatedText: string;
    confidence: number;
  }> {
    const client = await this.getClient();

    const completion = await client.chat.completions.create({
      model: (await this.getConfig()).modelName,
      messages: [
        {
          role: 'system',
          content: `You are a professional translator. Translate the following Chinese text to ${targetLanguage}.
IMPORTANT:
1. Return ONLY a JSON object with this exact structure: {"translation": "your translation here", "confidence": 0.0-1.0}
2. The translation should be natural, fluent, and culturally appropriate.
3. For standard scenarios (product info, addresses, appointments), confidence should be 0.85-1.0.
4. For complex sentences or idioms, confidence should be 0.6-0.8.
5. If the text is unclear or ambiguous, confidence should be below 0.6.`,
        },
        {
          role: 'user',
          content: `Translate to ${targetLanguage}: "${text}"`,
        },
      ] as any,
      temperature: 0.3,
      max_tokens: 1000,
    });

    try {
      const parsed = JSON.parse((completion.choices[0].message.content || '{}').trim());
      return {
        translatedText: parsed.translation || text,
        confidence: parsed.confidence || 0.7,
      };
    } catch (error: any) {
      logger.error('Translation parse failed', { error: error.message, text, targetLanguage });
      return { translatedText: text, confidence: 0.3 };
    }
  }

  // 批量翻译（优化性能）
  async translateBatch(
    texts: string[],
    targetLanguage: string
  ): Promise<Array<{ translatedText: string; confidence: number }>> {
    const client = await this.getClient();

    const completion = await client.chat.completions.create({
      model: (await this.getConfig()).modelName,
      messages: [
        {
          role: 'system',
          content: `You are a professional translator. Translate the following Chinese texts to ${targetLanguage}.
Return a JSON array with this structure: [{"translation": "...", "confidence": 0.0-1.0}, ...]
Maintain the same order as input.`,
        },
        {
          role: 'user',
          content: `Translate these ${texts.length} texts to ${targetLanguage}:\n${texts
            .map((t, i) => `${i + 1}. ${t}`)
            .join('\n')}`,
        },
      ] as any,
      temperature: 0.3,
      max_tokens: 2000,
    });

    try {
      const parsed = JSON.parse((completion.choices[0].message.content || '[]').trim());
      return parsed.map((item: any, index: number) => ({
        translatedText: item.translation || texts[index],
        confidence: item.confidence || 0.7,
      }));
    } catch (error: any) {
      logger.error('Batch translation parse failed', { error: error.message, count: texts.length });
      return Promise.all(texts.map((text) => this.translateText(text, targetLanguage)));
    }
  }
}
