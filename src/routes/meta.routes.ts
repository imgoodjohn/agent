import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth';
import * as metaController from '../controllers/meta.controller';

const router = Router();

router.use(authenticate);

// Meta ad account CRUD
router.post('/accounts', authorize('admin'), metaController.createAccount);
router.get('/accounts', metaController.listAccounts);
router.put('/accounts/:id', authorize('admin'), metaController.updateAccount);
router.delete('/accounts/:id', authorize('admin'), metaController.deleteAccount);

// Sync
router.post('/sync/:id', authorize('admin'), metaController.syncAccount);
router.post('/sync-all', authorize('admin'), metaController.syncAllAccounts);

// Budget rules
router.post('/budget-rules', authorize('admin'), metaController.createBudgetRule);
router.get('/budget-rules', metaController.listBudgetRules);
router.put('/budget-rules/:id', authorize('admin'), metaController.updateBudgetRule);
router.delete('/budget-rules/:id', authorize('admin'), metaController.deleteBudgetRule);
router.post('/apply-budget-rules', authorize('admin'), metaController.applyBudgetRules);

// Campaigns
router.get('/campaigns', metaController.listCampaigns);

// Reports
router.get('/reports/daily', metaController.getDailyReport);
router.get('/insights', metaController.getInsights);

// Adsets
router.get('/adsets', metaController.listAdsets);

// Multi-account comparison
router.get('/comparison', metaController.getComparison);

export default router;
