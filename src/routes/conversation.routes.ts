import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as conversationController from '../controllers/conversation.controller';

const router = Router();

// All routes require authentication
router.use(authenticate);

// POST /api/conversations - Create a new conversation
router.post('/', conversationController.createConversation);

// GET /api/conversations/:id - Retrieve conversation details by ID
router.get('/:id', conversationController.getConversationById);

// GET /api/conversations - List conversations with pagination
router.get('/', conversationController.listConversations);

// GET /api/conversations/:id/messages/search - Search messages within a conversation
router.get('/:id/messages/search', conversationController.searchMessages);

export default router;
