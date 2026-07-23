import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { CronService } from '../services/cron.service';
import { ExportService } from '../services/export.service';

const router = Router();
const cronService = new CronService();
const exportService = new ExportService();

router.use(authenticate);

router.post('/run-follow-ups', async (_req, res, next) => {
  try {
    const result = await cronService.runFollowUps();
    res.json({ status: 'success', data: result });
  } catch (error) {
    return next(error);
  }
});

router.post('/run-scheduled-messages', async (_req, res, next) => {
  try {
    const count = await cronService.runScheduledMessages();
    res.json({ status: 'success', data: { sent: count } });
  } catch (error) {
    return next(error);
  }
});

router.post('/run-meta-sync', async (_req, res, next) => {
  try {
    const result = await cronService.runMetaSync();
    res.json({ status: 'success', data: { results: result } });
  } catch (error) {
    return next(error);
  }
});

router.post('/run-budget-rules', async (_req, res, next) => {
  try {
    const result = await cronService.runBudgetRules();
    res.json({ status: 'success', data: { results: result } });
  } catch (error) {
    return next(error);
  }
});

router.post('/export-leads', async (req, res, next) => {
  try {
    const { date, email } = req.body;
    const result = await exportService.exportLeads(date ? new Date(date) : undefined, email);
    res.json({ status: 'success', data: result });
  } catch (error) {
    return next(error);
  }
});

export default router;
