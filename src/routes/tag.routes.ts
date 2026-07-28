import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { tagService } from '../services/tag.service';
import { asyncHandler } from '../middleware/errorHandler';
import { cached, invalidate } from '../services/cache.service';

const router = Router();

router.use(authenticate);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const tags = await cached('tags:all', 30, () => tagService.listTags());
    return res.json({ status: 'success', data: { tags } });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const { id, name, color } = req.body;
    const tag = await tagService.createTag({ id, name, color });
    invalidate('tags:all');
    return res.status(201).json({ status: 'success', data: { tag } });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const { name, color } = req.body;
    const tag = await tagService.updateTag(req.params.id, { name, color });
    invalidate('tags:all');
    return res.json({ status: 'success', data: { tag } });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await tagService.deleteTag(req.params.id);
    invalidate('tags:all');
    return res.json({ status: 'success' });
  })
);

export default router;
