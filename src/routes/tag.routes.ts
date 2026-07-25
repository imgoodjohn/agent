import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { tagService } from '../services/tag.service';
import { asyncHandler } from '../middleware/errorHandler';
import { cached } from '../services/cache.service';

const router = Router();

router.use(authenticate);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const tags = await cached('tags:all', 30, () => tagService.listTags());
    return res.json({ status: 'success', data: { tags } });
  })
);

export default router;
