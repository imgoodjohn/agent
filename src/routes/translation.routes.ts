import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as translationController from '../controllers/translation.controller';

const router = Router();

// All routes require authentication
router.use(authenticate);

// POST /api/translate - Translate text (Chinese -> target language)
router.post('/', translationController.translateText);

// POST /api/translate/batch - Batch translate texts
router.post('/batch', translationController.translateBatch);

// POST /api/translate/detect - Detect text language
router.post('/detect', translationController.detectLanguage);

export default router;
