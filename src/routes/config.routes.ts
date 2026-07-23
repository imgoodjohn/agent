import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import * as configController from '../controllers/config.controller';

const router = Router();

// All routes require authentication and admin role
router.use(authenticate);
router.use(authorize('admin'));

// POST /api/config/credentials - Configure OpenAI SDK credentials
router.post('/credentials', configController.setCredentials);

// GET /api/config/credentials - Get current credentials configuration
router.get('/credentials', configController.getCredentials);

export default router;
