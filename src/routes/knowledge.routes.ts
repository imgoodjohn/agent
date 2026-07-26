import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import prisma from '../config/database';
import { asyncHandler } from '../middleware/errorHandler';

const router = Router();

// 所有路由需要认证
router.use(authenticate);

// 获取知识库列表
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { search } = req.query;

    const where: any = {};
    if (search) {
      where.OR = [
        { question: { contains: search as string, mode: 'insensitive' } },
        { answer: { contains: search as string, mode: 'insensitive' } },
        { tags: { hasSome: [search as string] } },
      ];
    }

    const items = await prisma.knowledge.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
    });

    res.json({ items });
  })
);

// 获取单个知识库条目
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;

    const item = await prisma.knowledge.findUnique({
      where: { id },
    });

    if (!item) {
      return res.status(404).json({ message: 'Knowledge item not found' });
    }

    return res.json(item);
  })
);

// 创建知识库条目
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { question, answer, category, tags } = req.body;

    if (!question || !answer) {
      return res.status(400).json({ message: 'Question and answer are required' });
    }

    const item = await prisma.knowledge.create({
      data: {
        question,
        answer,
        category,
        tags: tags || [],
      },
    });

    return res.status(201).json(item);
  })
);

// 更新知识库条目
router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { question, answer, category, tags } = req.body;

    const item = await prisma.knowledge.update({
      where: { id },
      data: {
        question,
        answer,
        category,
        tags: tags || [],
      },
    });

    res.json(item);
  })
);

// 删除知识库条目
router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;

    await prisma.knowledge.delete({
      where: { id },
    });

    res.json({ message: 'Knowledge item deleted successfully' });
  })
);

// 搜索知识库（用于 AI 检索）
router.post(
  '/search',
  asyncHandler(async (req, res) => {
    const { query, limit = 5 } = req.body;

    if (!query) {
      return res.status(400).json({ message: 'Query is required' });
    }

    // 简单的关键词搜索，可以后续升级为向量搜索
    const items = await prisma.knowledge.findMany({
      where: {
        OR: [
          { question: { contains: query, mode: 'insensitive' } },
          { answer: { contains: query, mode: 'insensitive' } },
        ],
      },
      take: limit,
      orderBy: { updatedAt: 'desc' },
    });

    return res.json({ items });
  })
);

export default router;
