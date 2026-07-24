import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import prisma from '../config/database';
import { asyncHandler } from '../middleware/errorHandler';
import { tagService } from '../services/tag.service';

const router = Router();

router.use(authenticate);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const tags = await tagService.listTags();
    return res.json({ status: 'success', data: { tags } });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { id, name, color } = req.body;
    if (!id || !name) {
      return res.status(400).json({ status: 'error', message: 'id and name are required' });
    }
    const tag = await prisma.tag.create({
      data: { id: String(id).toLowerCase().trim(), name, color },
    });
    return res.status(201).json({ status: 'success', data: { tag } });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { name, color } = req.body;
    const tag = await prisma.tag.update({
      where: { id },
      data: { name, color },
    });
    return res.json({ status: 'success', data: { tag } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    await prisma.tag.delete({ where: { id } });
    return res.json({ status: 'success', message: 'Tag deleted' });
  })
);

export default router;
