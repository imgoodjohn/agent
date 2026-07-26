import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../config/database';
import { AppError } from './errorHandler';
import { t } from '../utils/i18n';

export interface AuthRequest extends Request {
  userId?: string;
  userRole?: string;
}

export const authenticate = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, t('errors.unauthorized'));
    }

    const token = authHeader.substring(7);
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as {
      userId: string;
      role: string;
    };

    // 确保账号仍有效，避免禁用后 token 仍可用
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: { isActive: true, role: true },
    });
    if (!user || !user.isActive) {
      throw new AppError(401, t('errors.unauthorized'));
    }

    req.userId = decoded.userId;
    req.userRole = user.role;
    next();
  } catch (error) {
    return next(new AppError(401, t('errors.invalid_token')));
  }
};

export const authorize = (...roles: string[]) => {
  return (req: AuthRequest, _res: Response, next: NextFunction) => {
    if (!req.userRole || !roles.includes(req.userRole)) {
      return next(new AppError(403, t('errors.forbidden')));
    }
    next();
  };
};
