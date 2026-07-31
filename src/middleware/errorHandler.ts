import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/library';
import { logger } from '../utils/logger';
import { t } from '../utils/i18n';

export class AppError extends Error {
  constructor(
    public statusCode: number,
    public message: string,
    public isOperational = true
  ) {
    super(message);
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

// Async handler wrapper to catch errors in async route handlers
export const asyncHandler = (
  fn: (req: Request, res: Response, next: NextFunction) => Promise<any> | any
) => {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

export const errorHandler = (
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  logger.error('Error occurred', {
    error: err.message,
    stack: err.stack,
    url: _req.url,
    method: _req.method,
  });

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      status: 'error',
      message: err.message,
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      status: 'error',
      message: t('validation.invalid_input'),
      errors: err.errors,
    });
  }

  if (err instanceof PrismaClientKnownRequestError) {
    switch (err.code) {
      case 'P2025':
        return res.status(404).json({ status: 'error', message: 'Resource not found' });
      case 'P2002':
        return res.status(409).json({ status: 'error', message: 'Duplicate entry' });
      case 'P2003':
        return res.status(400).json({ status: 'error', message: 'Invalid reference to related data' });
      case 'P2006':
      case 'P2007':
        return res.status(400).json({ status: 'error', message: 'Invalid data format' });
      default:
        logger.error('Database error', { code: err.code, message: err.message });
        return res.status(500).json({ status: 'error', message: t('errors.internal_server_error') });
    }
  }

  return res.status(500).json({
    status: 'error',
    message: t('errors.internal_server_error'),
  });
};
