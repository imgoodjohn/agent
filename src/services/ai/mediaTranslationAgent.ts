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

    for (const part of parts) {
      try {
        const translation = await this.translatePart(part);
        results.push(translation);
      } catch (error: any) {
        logger.error('Media translation failed', { type: part.type, error: error.message });
        results.push({
          type: part.type,
          originalText: part.type === 'text' ? part.content || '' : `[${part.type} translation failed]`,
          originalTextZh: part.type === 'text' ? part.content || '' : `[${part.type} 转译失败]`,
          confidence: 0.1,
        });
      }
    }

    return results;
  }

  private async translatePart(part: MediaPart): Promise<MediaTranslation> {
    if (part.type === 'text' && part.content) {
      const originalText = part.content.trim();
      const originalTextZh = await this.translateToZh(originalText);
      return {
        type: 'text',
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
        originalText,
        originalTextZh,
      };
    }

    // Fallback for unsupported or empty parts
    const originalText = part.content || `[${part.type} message]`;
    return {
      type: part.type,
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
