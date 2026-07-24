import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as workflowController from '../controllers/workflow.controller';

const router = Router();

router.use(authenticate);

router.post('/rules', workflowController.createRule);
router.get('/rules', workflowController.listRules);
router.post('/rules/:id/trigger', workflowController.triggerRuleById);
router.put('/rules/:id', workflowController.updateRule);
router.delete('/rules/:id', workflowController.deleteRule);
router.post('/trigger', workflowController.triggerWorkflow);
router.post('/run-scheduled', workflowController.runScheduledMessages);
router.post('/run-follow-ups', workflowController.runFollowUps);
router.get('/executions', workflowController.listExecutions);

export default router;
