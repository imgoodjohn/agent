import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as inboxController from '../controllers/inbox.controller';
import { takeOverConversation } from '../controllers/takeover.controller';

const router = Router();

// All routes require authentication
router.use(authenticate);

// GET /api/inbox/conversations - List conversations with filters
router.get('/conversations', inboxController.listConversations);

// GET /api/inbox/stats - Get conversation statistics
router.get('/stats', inboxController.getConversationStats);

// PUT /api/inbox/conversations/:id/status - Update conversation status
router.put('/conversations/:id/status', inboxController.updateConversationStatus);

// PUT /api/inbox/conversations/:id/assign - Assign conversation to agent
router.put('/conversations/:id/assign', inboxController.assignConversation);

// POST /api/inbox/conversations/:id/take-over - Take over conversation (接管会话)
router.post('/conversations/:id/take-over', takeOverConversation);

// PUT /api/inbox/conversations/:id/priority - Update conversation priority
router.put('/conversations/:id/priority', inboxController.updateConversationPriority);

// PUT /api/inbox/conversations/:id/notes - Update internal notes
router.put('/conversations/:id/notes', inboxController.updateInternalNotes);

// POST /api/inbox/conversations/:id/switch-to-ai - Switch back to AI mode
router.post('/conversations/:id/switch-to-ai', inboxController.switchToAI);

// GET /api/inbox/customers/:customerId/orders - Get customer orders
router.get('/customers/:customerId/orders', inboxController.getCustomerOrders);

// POST /api/inbox/conversations/batch - Batch update conversations
router.post('/conversations/batch', inboxController.batchUpdateConversations);

export default router;
