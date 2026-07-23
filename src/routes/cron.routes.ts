import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { CronService } from '../services/cron.service';
import { ExportService } from '../services/export.service';
import prisma from '../config/database';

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

// Admin log views
router.get('/follow-up-logs', async (_req, res, next) => {
  try {
    const logs = await prisma.followUpLog.findMany({
      include: { customer: { select: { phoneNumber: true } } },
      orderBy: { sentAt: 'desc' },
      take: 200,
    });
    res.json({ status: 'success', data: { logs } });
  } catch (error) {
    return next(error);
  }
});

router.get('/scheduled-messages', async (_req, res, next) => {
  try {
    const messages = await prisma.scheduledMessage.findMany({
      include: { customer: { select: { phoneNumber: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({ status: 'success', data: { messages } });
  } catch (error) {
    return next(error);
  }
});

router.get('/lead-exports', async (_req, res, next) => {
  try {
    const leadExports = await prisma.leadExport.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ status: 'success', data: { exports: leadExports } });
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
