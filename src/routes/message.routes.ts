import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as messageController from '../controllers/message.controller';

const router = Router();

// All routes require authentication
router.use(authenticate);

// POST /api/messages - Send message to customer
router.post('/', messageController.sendMessage);

export default router;
