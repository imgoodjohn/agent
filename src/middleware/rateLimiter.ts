import rateLimit from 'express-rate-limit';
import { t } from '../utils/i18n';

export const rateLimiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000'),
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '1000'),
  message: t('errors.rate_limit_exceeded'),
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    if (process.env.NODE_ENV === 'development') return true;
    return req.path === '/health' || req.path.endsWith('/webhook');
  },
});
