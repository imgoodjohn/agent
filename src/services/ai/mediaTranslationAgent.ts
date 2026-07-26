import { AIService } from './aiService';
import { logger } from '../../utils/logger';

export interface MediaPart {
  type: 'text' | 'voice' | 'image' | 'document';
  content?: string;
  buffer?: Buffer;
  mimeType?: string;
  caption?: string;
  audioUrl?: string;
  imageUrl?: string;
}

export interface MediaTranslation {
  type: MediaPart['type'];
  originalText: string;
  confidence?: number;
  audioUrl?: string;
  imageUrl?: string;
}

interface RecognitionResult {
  type: MediaPart['type'];
  originalText: string;
  confidence?: number;
  language?: string;
  audioUrl?: string;
  imageUrl?: string;
}

/**
 * 独立的媒体识别 Agent：只负责把语音/图片/文档/文本转成原文。
 * 中文翻译统一交给业务回复 Agent 在生成回复时一并完成，不需要单独的翻译模型。
 * 它不处理客服逻辑，也不带工具调用。
 */
export class MediaTranslationAgent {
  private voiceService: AIService;
  private imageService: AIService;

  constructor(
    voiceService: AIService = new AIService('voice'),
    imageService: AIService = new AIService('image')
  ) {
    this.voiceService = voiceService;
    this.imageService = imageService;
  }

  async translateParts(parts: MediaPart[], contextMessages: string[] = []): Promise<MediaTranslation[]> {
    // 1. 批量识别（保留顺序），语音/图片/文档并行处理
    const recognitionPromises = parts.map((part, index) =>
      this.recognizePart(part, index, contextMessages).catch((error: any) => {
        logger.error('Media recognition failed', { type: part.type, index, error: error.message });
        return this.fallbackRecognition(part);
      })
    );
    const recognized = await Promise.all(recognitionPromises);

    // 2. 保持原顺序返回；中文翻译由业务回复 Agent 统一输出
    return recognized.map((r) => ({
      ...r,
    }));
  }

  private async recognizePart(part: MediaPart, _index: number, contextMessages: string[] = []): Promise<RecognitionResult> {
    if (part.type === 'text' && part.content) {
      return {
        type: 'text',
        originalText: part.content.trim(),
      };
    }

    if (part.type === 'voice') {
      // 模拟场景下可能直接提供转录文本；真实 WhatsApp webhook 只会提供 buffer
      if (part.content) {
        return {
          type: 'voice',
          originalText: part.content.trim(),
          audioUrl: part.audioUrl,
        };
      }
      if (part.buffer) {
        const { text, confidence, language } = await this.voiceService.voiceToText(
          part.buffer,
          part.mimeType || 'audio/ogg'
        );
        return {
          type: 'voice',
          originalText: text.trim(),
          confidence,
          language,
          audioUrl: part.audioUrl,
        };
      }
    }

    if (part.type === 'image' && part.buffer) {
      const contextBlock = contextMessages.length
        ? `Recent customer messages (match their language/style):\n${contextMessages.slice(-3).join('\n')}\n`
        : '';
      const systemPrompt = `You are a multilingual image description assistant.
1. Describe the image in the language used in the customer's recent messages. If no context, describe in the language most prominent in the image.
2. Output ONLY the description text, no markdown, no JSON.
3. Do not guess prices or stock; only describe what is visible.
4. The description is for reference only; the customer's own text/voice message takes precedence.
${contextBlock}`;
      const prompt = part.caption
        ? `Describe this image. The user provided this caption: "${part.caption}".`
        : 'Describe this image in detail, including any visible product, brand, or model.';
      const { description, confidence } = await this.imageService.describeImage(
        part.buffer,
        part.mimeType || 'image/jpeg',
        prompt,
        systemPrompt
      );
      return {
        type: 'image',
        originalText: description.trim(),
        confidence,
        imageUrl: part.imageUrl,
      };
    }

    if (part.type === 'document') {
      return {
        type: 'document',
        originalText: part.content || '[document]',
      };
    }

    return {
      type: part.type,
      originalText: part.content || `[${part.type} message]`,
    };
  }

  private fallbackRecognition(part: MediaPart): RecognitionResult {
    const originalText =
      part.type === 'text'
        ? part.content || ''
        : `[${part.type} recognition failed]`;
    return {
      type: part.type,
      originalText,
      confidence: 0.1,
      audioUrl: part.audioUrl,
      imageUrl: part.imageUrl,
    };
  }
}
