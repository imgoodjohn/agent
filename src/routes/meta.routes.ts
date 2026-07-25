import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as metaController from '../controllers/meta.controller';

const router = Router();

router.use(authenticate);

// Meta ad account CRUD
router.post('/accounts', metaController.createAccount);
router.get('/accounts', metaController.listAccounts);
router.put('/accounts/:id', metaController.updateAccount);
router.delete('/accounts/:id', metaController.deleteAccount);

// Sync
router.post('/sync/:id', metaController.syncAccount);
router.post('/sync-all', metaController.syncAllAccounts);

// Budget rules
router.post('/budget-rules', metaController.createBudgetRule);
router.get('/budget-rules', metaController.listBudgetRules);
router.put('/budget-rules/:id', metaController.updateBudgetRule);
router.delete('/budget-rules/:id', metaController.deleteBudgetRule);
router.post('/apply-budget-rules', metaController.applyBudgetRules);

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
