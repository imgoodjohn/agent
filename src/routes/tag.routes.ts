import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { tagService } from '../services/tag.service';
import { asyncHandler } from '../middleware/errorHandler';

const router = Router();

router.use(authenticate);

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const tags = await tagService.listTags();
    return res.json({ status: 'success', data: { tags } });
  })
);

export default router;
