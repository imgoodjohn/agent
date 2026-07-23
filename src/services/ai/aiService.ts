import axios from 'axios';
import prisma from '../../config/database';
import { logger } from '../../utils/logger';

interface AIConfig {
  provider: 'ollama' | 'openai' | 'custom';
  apiUrl?: string;
  apiKey?: string;
  modelName: string;
  temperature?: number;
  maxTokens?: number;
  customEndpoint?: string;
  confidenceThreshold?: number; // 置信度阈值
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

  // 获取 AI 配置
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

    if (dbConfig) {
      const isOllama =
        (dbConfig.openaiModel || '').toLowerCase().includes('ollama') ||
        (dbConfig.customEndpoint || '').includes('11434');
      const isCustom =
        !!dbConfig.customEndpoint &&
        !dbConfig.customEndpoint.includes('openai.com');

      this.config = {
        provider: isOllama ? 'ollama' : isCustom ? 'custom' : 'openai',
        apiUrl: dbConfig.customEndpoint || (isOllama ? (process.env.OLLAMA_API_URL || 'http://localhost:11434') : undefined),
        apiKey: dbConfig.openaiApiKey || undefined,
        modelName: dbConfig.openaiModel,
        temperature: 0.7,
        maxTokens: 1000,
        customEndpoint: dbConfig.customEndpoint || undefined,
        confidenceThreshold: dbConfig.confidenceThreshold?.toNumber() || 0.7,
      };
    } else {
      // 使用默认配置
      this.config = {
        provider: 'ollama',
        apiUrl: process.env.OLLAMA_API_URL || 'http://localhost:11434',
        modelName: process.env.OLLAMA_MODEL || 'llama3.1:8b',
        temperature: 0.7,
        maxTokens: 1000,
      };
    }

    return this.config;
  }

  // 调用 Ollama API
  async callOllama(messages: Message[], tools?: any[]): Promise<ChatResponse> {
    const config = await this.getConfig();

    if (config.provider !== 'ollama') {
      throw new Error('Provider is not Ollama');
    }

    try {
      const response = await axios.post(
        `${config.apiUrl}/api/chat`,
        {
          model: config.modelName,
          messages,
          tools,
          stream: false,
          options: {
            temperature: config.temperature,
            num_predict: config.maxTokens,
          },
        },
        { timeout: 60000 }
      );

      const message = response.data.message;

      return {
        content: message.content || '',
        tool_calls: message.tool_calls,
      };
    } catch (error: any) {
      logger.error('Ollama API call failed', {
        error: error.message,
        config: { apiUrl: config.apiUrl, model: config.modelName },
      });
      throw new Error(`Ollama API error: ${error.message}`);
    }
  }

  // 调用 OpenAI API（或自定义兼容端点）
  async callOpenAI(messages: Message[], tools?: any[]): Promise<ChatResponse> {
    const config = await this.getConfig();

    if ((config.provider !== 'openai' && config.provider !== 'custom') || !config.apiKey) {
      throw new Error('Provider is not OpenAI/Custom or API key missing');
    }

    // 使用自定义端点或默认 OpenAI 端点
    const apiUrl = config.customEndpoint || 'https://api.openai.com/v1/chat/completions';

    try {
      const response = await axios.post(
        apiUrl,
        {
          model: config.modelName,
          messages,
          tools,
          tool_choice: tools ? 'auto' : undefined,
          temperature: config.temperature,
          max_tokens: config.maxTokens,
        },
        {
          headers: {
            'Authorization': `Bearer ${config.apiKey}`,
            'Content-Type': 'application/json',
          },
          timeout: 60000,
        }
      );

      const message = response.data.choices[0].message;

      return {
        content: message.content || '',
        tool_calls: message.tool_calls,
      };
    } catch (error: any) {
      logger.error('OpenAI/Custom API call failed', {
        error: error.message,
        status: error.response?.status,
        endpoint: apiUrl,
      });
      throw new Error(`OpenAI/Custom API error: ${error.message}`);
    }
  }

  // 统一调用接口
  async chat(messages: Message[], tools?: any[]): Promise<ChatResponse> {
    const config = await this.getConfig();

    logger.debug('AI chat request', {
      provider: config.provider,
      model: config.modelName,
      messageCount: messages.length,
      hasTools: !!tools,
    });

    const startTime = Date.now();

    let response: ChatResponse;

    if (config.provider === 'ollama') {
      response = await this.callOllama(messages, tools);
    } else {
      // openai 或 custom 都用 OpenAI 兼容接口
      response = await this.callOpenAI(messages, tools);
    }

    const duration = Date.now() - startTime;

    logger.info('AI chat completed', {
      provider: config.provider,
      duration: `${duration}ms`,
      hasToolCalls: !!response.tool_calls,
    });

    return response;
  }

  // 检测语言
  async detectLanguage(text: string): Promise<string> {
    const messages: Message[] = [
      {
        role: 'system',
        content: 'You are a language detection assistant. Respond with ONLY the ISO 639-1 language code (e.g., "en", "zh", "ar", "es"). No explanation.',
      },
      {
        role: 'user',
        content: `Detect the language of this text: "${text}"`,
      },
    ];

    const response = await this.chat(messages);
    const lang = response.content.trim().toLowerCase();

    // 验证语言代码
    const validLangs = ['en', 'zh', 'ar', 'es', 'fr', 'de', 'ja', 'ko', 'pt', 'ru'];
    return validLangs.includes(lang) ? lang : 'en';
  }

  // 语音转文字 (Whisper) - 返回文本、置信度和语言
  async voiceToText(audioBuffer: Buffer, mimeType: string): Promise<{
    text: string;
    confidence: number;
    language: string;
  }> {
    const config = await this.getConfig();

    if (config.provider === 'ollama') {
      // Ollama exposes an OpenAI-compatible /v1/audio/transcriptions endpoint
      try {
        const formData = new FormData();
        const blob = new Blob([audioBuffer], { type: mimeType });
        formData.append('file', blob, 'audio.ogg');
        formData.append('model', process.env.WHISPER_MODEL || 'whisper-1');
        formData.append('response_format', 'verbose_json');

        const response = await axios.post(
          `${config.apiUrl}/v1/audio/transcriptions`,
          formData,
          {
            headers: {
              'Authorization': `Bearer ${config.apiKey || 'ollama'}`,
              'Content-Type': 'multipart/form-data',
            },
            timeout: 120000,
          }
        );

        const text = response.data.text || '';
        const language = response.data.language || 'unknown';

        const segments = response.data.segments || [];
        const avgConfidence = segments.length > 0
          ? segments.reduce((sum: number, seg: any) => sum + (seg.no_speech_prob || 0), 0) / segments.length
          : 0.85;
        const confidence = 1 - avgConfidence;

        return { text, confidence, language };
      } catch (error: any) {
        logger.error('Ollama Whisper failed', { error: error.message });
        throw new Error(`Whisper error: ${error.message}`);
      }
    } else {
      // OpenAI Whisper
      try {
        const formData = new FormData();
        const blob = new Blob([audioBuffer], { type: mimeType });
        formData.append('file', blob, 'audio.ogg');
        formData.append('model', 'whisper-1');
        formData.append('response_format', 'verbose_json'); // 获取详细信息包括置信度和语言

        const response = await axios.post(
          'https://api.openai.com/v1/audio/transcriptions',
          formData,
          {
            headers: {
              'Authorization': `Bearer ${config.apiKey}`,
              'Content-Type': 'multipart/form-data',
            },
            timeout: 120000,
          }
        );

        const text = response.data.text || '';
        const language = response.data.language || 'unknown'; // Whisper 自动检测语言

        // OpenAI 返回 segments 数组，每个 segment 有置信度
        const segments = response.data.segments || [];
        const avgConfidence = segments.length > 0
          ? segments.reduce((sum: number, seg: any) => sum + (seg.no_speech_prob || 0), 0) / segments.length
          : 0.85;

        // no_speech_prob 越低，置信度越高，所以用 1 - no_speech_prob
        const confidence = 1 - avgConfidence;

        return { text, confidence, language };
      } catch (error: any) {
        logger.error('OpenAI Whisper failed', { error: error.message });
        throw new Error(`Whisper error: ${error.message}`);
      }
    }
  }

  // 翻译文本（客服中文 -> 客户语言）
  async translateText(text: string, targetLanguage: string): Promise<{
    translatedText: string;
    confidence: number;
  }> {
    const messages: Message[] = [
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
    ];

    try {
      const response = await this.chat(messages);
      const parsed = JSON.parse(response.content.trim());

      return {
        translatedText: parsed.translation || text,
        confidence: parsed.confidence || 0.7,
      };
    } catch (error: any) {
      logger.error('Translation failed', { error: error.message, text, targetLanguage });

      // 降级：返回原文，低置信度
      return {
        translatedText: text,
        confidence: 0.3,
      };
    }
  }

  // 批量翻译（优化性能）
  async translateBatch(texts: string[], targetLanguage: string): Promise<Array<{
    translatedText: string;
    confidence: number;
  }>> {
    const messages: Message[] = [
      {
        role: 'system',
        content: `You are a professional translator. Translate the following Chinese texts to ${targetLanguage}.
Return a JSON array with this structure: [{"translation": "...", "confidence": 0.0-1.0}, ...]
Maintain the same order as input.`,
      },
      {
        role: 'user',
        content: `Translate these ${texts.length} texts to ${targetLanguage}:\n${texts.map((t, i) => `${i + 1}. ${t}`).join('\n')}`,
      },
    ];

    try {
      const response = await this.chat(messages);
      const parsed = JSON.parse(response.content.trim());

      return parsed.map((item: any, index: number) => ({
        translatedText: item.translation || texts[index],
        confidence: item.confidence || 0.7,
      }));
    } catch (error: any) {
      logger.error('Batch translation failed', { error: error.message, count: texts.length });

      // 降级：逐个翻译
      return Promise.all(texts.map(text => this.translateText(text, targetLanguage)));
    }
  }
}
