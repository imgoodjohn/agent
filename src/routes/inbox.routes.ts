import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as inboxController from '../controllers/inbox.controller';
import { takeOverConversation } from '../controllers/takeover.controller';

const router = Router();

// All routes require authentication
router.use(authenticate);

// GET /api/inbox/conversations - List conversations with filters
router.get('/conversations', inboxController.listConversations);

// GET /api/inbox/search - Global search across conversations and messages
router.get('/search', inboxController.searchConversations);

// GET /api/inbox/stats - Get conversation statistics
router.get('/stats', inboxController.getConversationStats);

// PUT /api/inbox/conversations/:id/status - Update conversation status
router.put('/conversations/:id/status', inboxController.updateConversationStatus);

// PUT /api/inbox/conversations/:id/assign - Assign conversation to agent
router.put('/conversations/:id/assign', inboxController.assignConversation);

// POST /api/inbox/conversations/:id/take-over - Take over conversation (接管会话)
router.post('/conversations/:id/take-over', takeOverConversation);

// POST /api/inbox/conversations/:id/read - Mark conversation messages as read
router.post('/conversations/:id/read', inboxController.markConversationRead);

// PUT /api/inbox/conversations/:id/priority - Update conversation priority
router.put('/conversations/:id/priority', inboxController.updateConversationPriority);

// POST /api/inbox/conversations/:id/switch-to-ai - Switch back to AI mode
router.post('/conversations/:id/switch-to-ai', inboxController.switchToAI);

// GET /api/inbox/customers/:customerId/orders - Get customer orders
router.get('/customers/:customerId/orders', inboxController.getCustomerOrders);

// GET /api/inbox/customers/:customerId/external-url - 生成一键跳转原平台链接
router.get('/customers/:customerId/external-url', inboxController.getExternalOrderUrl);

// POST /api/inbox/conversations/batch - Batch update conversations
router.post('/conversations/batch', inboxController.batchUpdateConversations);

export default router;
