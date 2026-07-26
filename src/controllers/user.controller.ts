import { Response, NextFunction } from 'express';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import prisma from '../config/database';
import { AppError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { logger } from '../utils/logger';
import { serializeDecimals } from '../utils/serialize';

const userSchema = z.object({
  email: z.string().email(),
  name: z.string().optional(),
  role: z.enum(['admin', 'agent']),
  isActive: z.boolean().optional().default(true),
  password: z.string().min(6).optional(),
});

const updateUserSchema = z.object({
  email: z.string().email().optional(),
  name: z.string().optional(),
  role: z.enum(['admin', 'agent']).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(6).optional(),
});

export const listUsers = async (
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: { id: true, email: true, name: true, role: true, isActive: true, takeoverCount: true, createdAt: true, updatedAt: true },
    });
    res.json({ status: 'success', data: { users: serializeDecimals(users) } });
  } catch (error) {
    return next(error);
  }
};

export const listAgents = async (
  _req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const agents = await prisma.user.findMany({
      where: { isActive: true, role: { in: ['agent', 'admin'] } },
      orderBy: { name: 'asc' },
      select: { id: true, email: true, name: true, role: true },
    });
    res.json({ status: 'success', data: { users: serializeDecimals(agents) } });
  } catch (error) {
    return next(error);
  }
};

export const createUser = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const data = userSchema.parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing) {
      throw new AppError(400, 'Email already exists');
    }

    const password = data.password || `Temp-${Date.now()}`;
    const passwordHash = await bcrypt.hash(password, parseInt(process.env.BCRYPT_ROUNDS || '10'));

    const user = await prisma.user.create({
      data: {
        email: data.email,
        name: data.name,
        role: data.role,
        isActive: data.isActive,
        passwordHash,
      },
      select: { id: true, email: true, name: true, role: true, isActive: true, takeoverCount: true, createdAt: true, updatedAt: true },
    });

    logger.info('User created by admin', { userId: user.id, by: req.userId });
    res.status(201).json({ status: 'success', data: { user: serializeDecimals(user) } });
  } catch (error) {
    return next(error);
  }
};

export const updateUser = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    const data = updateUserSchema.parse(req.body);

    const existingUser = await prisma.user.findUnique({ where: { id } });
    if (!existingUser) {
      throw new AppError(404, 'User not found');
    }

    if (data.email) {
      const existing = await prisma.user.findFirst({
        where: { email: data.email, id: { not: id } },
      });
      if (existing) {
        throw new AppError(409, 'Email already exists');
      }
    }

    // Prevent removing the last active admin
    if (existingUser.role === 'admin') {
      const losingAdminRole = data.role && data.role !== 'admin';
      const disablingAdmin = data.isActive === false;
      if (losingAdminRole || disablingAdmin) {
        const adminCount = await prisma.user.count({ where: { role: 'admin', isActive: true } });
        if (adminCount <= 1) {
          throw new AppError(409, 'Cannot remove the last active admin role');
        }
      }
    }

    const updateData: any = { ...data };
    if (data.password) {
      updateData.passwordHash = await bcrypt.hash(data.password, parseInt(process.env.BCRYPT_ROUNDS || '10'));
      delete updateData.password;
    }

    const user = await prisma.user.update({
      where: { id },
      data: updateData,
      select: { id: true, email: true, name: true, role: true, isActive: true, takeoverCount: true, createdAt: true, updatedAt: true },
    });

    logger.info('User updated', { userId: id, by: req.userId });
    res.json({ status: 'success', data: { user: serializeDecimals(user) } });
  } catch (error) {
    return next(error);
  }
};

export const deleteUser = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;

    if (id === req.userId) {
      throw new AppError(409, 'Cannot delete your own account');
    }

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(404, 'User not found');
    }

    if (existing.role === 'admin') {
      const adminCount = await prisma.user.count({ where: { role: 'admin', isActive: true } });
      if (adminCount <= 1) {
        throw new AppError(409, 'Cannot delete the last active admin');
      }
    }

    await prisma.user.delete({ where: { id } });
    logger.info('User deleted', { userId: id, by: req.userId });
    res.json({ status: 'success', message: 'User deleted' });
  } catch (error) {
    return next(error);
  }
};
