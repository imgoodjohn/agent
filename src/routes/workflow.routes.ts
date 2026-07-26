import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import * as workflowController from '../controllers/workflow.controller';

const router = Router();

router.use(authenticate);

router.post('/rules', workflowController.createRule);
router.get('/rules', workflowController.listRules);
router.post('/rules/:id/trigger', authorize('admin'), workflowController.triggerRuleById);
router.put('/rules/:id', workflowController.updateRule);
router.delete('/rules/:id', workflowController.deleteRule);
router.post('/trigger', authorize('admin'), workflowController.triggerWorkflow);
router.post('/run-scheduled', authorize('admin'), workflowController.runScheduledMessages);
router.post('/run-follow-ups', authorize('admin'), workflowController.runFollowUps);
router.get('/executions', workflowController.listExecutions);

export default router;
