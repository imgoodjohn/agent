import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth';
import { AIService } from '../services/ai/aiService';
import { detectTextLanguage } from '../services/knowledgeBase.service';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';

// Validation schemas
const translateTextSchema = z.object({
  text: z.string().min(1).max(5000),
  targetLanguage: z.string().min(2).max(5), // ISO 639-1 code
});

const translateBatchSchema = z.object({
  texts: z.array(z.string().min(1).max(5000)).min(1).max(10),
  targetLanguage: z.string().min(2).max(5),
});

/**
 * 翻译文本（客服中文 -> 客户语言）
 * POST /api/translate
 */
export const translateText = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { text, targetLanguage } = translateTextSchema.parse(req.body);

    const aiService = new AIService('translation');
    const result = await aiService.translateText(text, targetLanguage);

    logger.info('Translation completed', {
      userId: req.userId,
      targetLanguage,
      textLength: text.length,
      confidence: result.confidence,
    });

    res.json({
      status: 'success',
      message: t('common:success'),
      data: {
        originalText: text,
        translatedText: result.translatedText,
        confidence: result.confidence,
        targetLanguage,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * 批量翻译文本
 * POST /api/translate/batch
 */
export const translateBatch = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { texts, targetLanguage } = translateBatchSchema.parse(req.body);

    const aiService = new AIService('translation');
    const results = await aiService.translateBatch(texts, targetLanguage);

    logger.info('Batch translation completed', {
      userId: req.userId,
      targetLanguage,
      count: texts.length,
    });

    res.json({
      status: 'success',
      message: t('common:success'),
      data: {
        translations: results.map((result, index) => ({
          originalText: texts[index],
          translatedText: result.translatedText,
          confidence: result.confidence,
        })),
        targetLanguage,
      },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * 检测文本语言
 * POST /api/translate/detect
 */
export const detectLanguage = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { text } = z.object({
      text: z.string().min(1).max(5000),
    }).parse(req.body);

    const language = detectTextLanguage(text);

    logger.info('Language detected', {
      userId: req.userId,
      language,
      textLength: text.length,
    });

    res.json({
      status: 'success',
      message: t('common:success'),
      data: {
        text,
        language,
      },
    });
  } catch (error) {
    return next(error);
  }
};
