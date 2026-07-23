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
  sequence?: number;
  total?: number;
}

export interface MediaTranslation {
  type: MediaPart['type'];
  sequence: number;
  total: number;
  originalText: string;
  originalTextZh: string;
  confidence?: number;
  audioUrl?: string;
  imageUrl?: string;
}

/**
 * 独立的媒体转译 Agent：只负责把语音/图片/文档/文本转成原文+中文。
 * 它使用同一个 OpenAI-compatible endpoint 下配置的多模态/翻译模型，
 * 不处理客服逻辑，也不带工具调用。
 */
export class MediaTranslationAgent {
  private aiService: AIService;

  constructor() {
    // 使用 purpose='translation' 的配置；可独立配置转译模型
    this.aiService = new AIService('translation');
  }

  async translateParts(parts: MediaPart[]): Promise<MediaTranslation[]> {
    const results: MediaTranslation[] = [];

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const sequence = part.sequence ?? i + 1;
      const total = part.total ?? parts.length;

      try {
        const translation = await this.translatePart(part, sequence, total);
        results.push(translation);
      } catch (error: any) {
        logger.error('Media translation failed', { type: part.type, sequence, error: error.message });
        results.push({
          type: part.type,
          sequence,
          total,
          originalText: part.type === 'text' ? part.content || '' : `[${part.type} translation failed]`,
          originalTextZh: part.type === 'text' ? part.content || '' : `[${part.type} 转译失败]`,
          confidence: 0.1,
        });
      }
    }

    return results;
  }

  private async translatePart(part: MediaPart, sequence: number, total: number): Promise<MediaTranslation> {
    if (part.type === 'text' && part.content) {
      const originalText = part.content.trim();
      const originalTextZh = await this.translateToZh(originalText);
      return {
        type: 'text',
        sequence,
        total,
        originalText,
        originalTextZh,
      };
    }

    if (part.type === 'voice' && part.buffer) {
      const { text, confidence, language } = await this.aiService.voiceToText(part.buffer, part.mimeType || 'audio/ogg');
      const originalText = text.trim();
      const originalTextZh = language === 'zh' ? originalText : await this.translateToZh(originalText);
      return {
        type: 'voice',
        sequence,
        total,
        originalText,
        originalTextZh,
        confidence,
        audioUrl: part.audioUrl,
      };
    }

    if (part.type === 'image' && part.buffer) {
      const systemPrompt = `You are a multilingual image description assistant.
1. Describe the image in the language that appears most prominent in the image.
2. Output ONLY the description text, no markdown, no JSON.
3. Do not guess prices or stock; only describe what is visible.`;
      const prompt = part.caption
        ? `Describe this image. The user provided this caption: "${part.caption}".`
        : 'Describe this image in detail, including any visible product, brand, or model.';
      const { description, confidence } = await this.aiService.describeImage(
        part.buffer,
        part.mimeType || 'image/jpeg',
        prompt,
        systemPrompt
      );
      const originalText = description.trim();
      const originalTextZh = await this.translateToZh(originalText);
      return {
        type: 'image',
        sequence,
        total,
        originalText,
        originalTextZh,
        confidence,
        imageUrl: part.imageUrl,
      };
    }

    if (part.type === 'document') {
      const originalText = part.content || '[document]';
      const originalTextZh = await this.translateToZh(originalText);
      return {
        type: 'document',
        sequence,
        total,
        originalText,
        originalTextZh,
      };
    }

    // Fallback for unsupported or empty parts
    const originalText = part.content || `[${part.type} message]`;
    return {
      type: part.type,
      sequence,
      total,
      originalText,
      originalTextZh: originalText,
    };
  }

  private async translateToZh(text: string): Promise<string> {
    if (!text || /^[\u4e00-\u9fa5]/.test(text.trim())) {
      return text;
    }
    const result = await this.aiService.translateText(text, 'zh');
    return result.translatedText || text;
  }
}
