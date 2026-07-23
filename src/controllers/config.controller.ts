import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';

// In-memory storage for credentials (in production, use secure storage or environment variables)
let credentials = {
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4',
};

// Validation schemas
const setCredentialsSchema = z.object({
  openaiApiKey: z.string().optional(),
  openaiModel: z.string().optional(),
});

// Set credentials
export const setCredentials = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = setCredentialsSchema.parse(req.body);

    if (data.openaiApiKey) {
      credentials.openaiApiKey = data.openaiApiKey;
    }
    if (data.openaiModel) {
      credentials.openaiModel = data.openaiModel;
    }

    logger.info('Credentials updated', {
      userId: req.userId,
      hasApiKey: !!credentials.openaiApiKey,
      model: credentials.openaiModel,
    });

    res.json({
      status: 'success',
      message: t('config.credentials_updated'),
    });
  } catch (error) {
    next(error);
  }
};

// Get credentials (masked)
export const getCredentials = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    res.json({
      status: 'success',
      data: {
        openaiApiKey: credentials.openaiApiKey
          ? `${credentials.openaiApiKey.slice(0, 7)}...${credentials.openaiApiKey.slice(-4)}`
          : '',
        openaiModel: credentials.openaiModel,
      },
    });
  } catch (error) {
    next(error);
  }
};
