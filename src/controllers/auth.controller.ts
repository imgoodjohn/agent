import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import prisma from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { t } from '../utils/i18n';
import { logger } from '../utils/logger';

// Validation schemas
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  role: z.enum(['agent', 'admin']).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
  totpToken: z.string().optional(),
});

const verify2FASchema = z.object({
  token: z.string().length(6),
});

const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

const resetPasswordSchema = z.object({
  token: z.string(),
  newPassword: z.string().min(8),
});

// Register new user
export const register = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { email, password, role } = registerSchema.parse(req.body);

    // Check if user exists
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new AppError(400, t('errors.email_already_exists'));
    }

    // Hash password
    const passwordHash = await bcrypt.hash(
      password,
      parseInt(process.env.BCRYPT_ROUNDS || '10')
    );

    // First registered user becomes admin automatically
    const existingUserCount = await prisma.user.count();
    const assignedRole = existingUserCount === 0 ? 'admin' : role || 'agent';

    // Create user
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        role: assignedRole,
      },
      select: {
        id: true,
        email: true,
        role: true,
        createdAt: true,
      },
    });

    logger.info('User registered', { userId: user.id, email: user.email });

    res.status(201).json({
      status: 'success',
      data: { user },
    });
  } catch (error) {
    return next(error);
  }
};

// Login user
export const login = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { email, password, totpToken } = loginSchema.parse(req.body);

    // Find user
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw new AppError(401, t('errors.invalid_credentials'));
    }

    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.passwordHash);
    if (!isValidPassword) {
      throw new AppError(401, t('errors.invalid_credentials'));
    }

    // Check 2FA if enabled
    if (user.totpEnabled && user.totpSecret) {
      if (!totpToken) {
        return res.status(200).json({
          status: 'requires_2fa',
          message: t('auth.2fa_required'),
        });
      }

      const isValid2FA = speakeasy.totp.verify({
        secret: user.totpSecret,
        encoding: 'base32',
        token: totpToken,
        window: 2,
      });

      if (!isValid2FA) {
        throw new AppError(401, t('errors.invalid_2fa_token'));
      }
    }

    // Generate JWT
    const token = jwt.sign(
      { userId: user.id, role: user.role },
      process.env.JWT_SECRET!,
      { expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'] }
    );

    // Audit log
    await prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'login',
        resource: 'auth',
        ipAddress: req.ip,
      },
    });

    logger.info('User logged in', { userId: user.id, email: user.email });

    res.json({
      status: 'success',
      data: {
        token,
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

// Setup 2FA
export const setup2FA = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    // Generate secret
    const secret = speakeasy.generateSecret({
      name: `WhatsApp AI Service (${req.userId})`,
    });

    // Generate QR code
    const qrCodeUrl = await QRCode.toDataURL(secret.otpauth_url!);

    res.json({
      status: 'success',
      data: {
        secret: secret.base32,
        qrCode: qrCodeUrl,
      },
    });
  } catch (error) {
    return next(error);
  }
};

// Verify and enable 2FA
export const verify2FA = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { token } = verify2FASchema.parse(req.body);
    const userId = req.userId!;
    const { secret } = req.body;

    if (!secret) {
      throw new AppError(400, t('validation.required_field'));
    }

    // Verify token
    const isValid = speakeasy.totp.verify({
      secret,
      encoding: 'base32',
      token,
      window: 2,
    });

    if (!isValid) {
      throw new AppError(400, t('errors.invalid_2fa_token'));
    }

    // Enable 2FA for user
    await prisma.user.update({
      where: { id: userId },
      data: {
        totpSecret: secret,
        totpEnabled: true,
      },
    });

    logger.info('2FA enabled', { userId });

    res.json({
      status: 'success',
      message: t('auth.2fa_enabled'),
    });
  } catch (error) {
    return next(error);
  }
};

// Forgot password
export const forgotPassword = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { email } = forgotPasswordSchema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      // Don't reveal if email exists
      return res.json({
        status: 'success',
        message: t('auth.password_reset_sent'),
      });
    }

    // Generate reset token
    const resetToken = jwt.sign(
      { userId: user.id, purpose: 'password_reset' },
      process.env.JWT_SECRET!,
      { expiresIn: '1h' as jwt.SignOptions['expiresIn'] }
    );

    // TODO: Send email with reset link
    logger.info('Password reset requested', { userId: user.id, email });

    res.json({
      status: 'success',
      message: t('auth.password_reset_sent'),
      // For development only - remove in production
      ...(process.env.NODE_ENV === 'development' && { resetToken }),
    });
  } catch (error) {
    return next(error);
  }
};

// Reset password
export const resetPassword = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const { token, newPassword } = resetPasswordSchema.parse(req.body);

    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as {
      userId: string;
      purpose: string;
    };

    if (decoded.purpose !== 'password_reset') {
      throw new AppError(400, t('errors.invalid_token'));
    }

    // Hash new password
    const passwordHash = await bcrypt.hash(
      newPassword,
      parseInt(process.env.BCRYPT_ROUNDS || '10')
    );

    // Update password
    await prisma.user.update({
      where: { id: decoded.userId },
      data: { passwordHash },
    });

    logger.info('Password reset completed', { userId: decoded.userId });

    res.json({
      status: 'success',
      message: t('auth.password_reset_success'),
    });
  } catch (error) {
    return next(error);
  }
};
