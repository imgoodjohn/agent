import { Router } from 'express';
import { basename } from 'path';
import { authenticate } from '../middleware/auth';
import { CronService } from '../services/cron.service';
import { BackupService } from '../services/backup.service';
import prisma from '../config/database';

const router = Router();
const cronService = new CronService();
const backupService = new BackupService();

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

// Lead exports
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
    const { startDate, endDate, email } = req.body;
    const range = startDate || endDate ? { startDate: startDate ? new Date(startDate) : undefined, endDate: endDate ? new Date(endDate) : undefined } : undefined;
    const result = await cronService.runLeadExport(range, email);
    res.json({ status: 'success', data: result });
  } catch (error) {
    return next(error);
  }
});

router.get('/export-leads/:id/download', async (req, res, next) => {
  try {
    const record = await prisma.leadExport.findUnique({ where: { id: req.params.id } });
    if (!record || !record.filePath) return res.status(404).json({ status: 'error', message: 'Not found' });
    return res.download(record.filePath, basename(record.filePath));
  } catch (error) {
    return next(error);
  }
});

// Meta report
router.post('/meta-report', async (req, res, next) => {
  try {
    const { date, email } = req.body;
    const result = await cronService.runMetaReport(date ? new Date(date) : undefined, email);
    res.json({ status: 'success', data: result });
  } catch (error) {
    return next(error);
  }
});

router.get('/meta-reports', async (_req, res, next) => {
  try {
    const reports = await prisma.metaAdReport.findMany({
      include: { account: { select: { name: true, accountId: true } } },
      orderBy: { reportDate: 'desc' },
      take: 100,
    });
    res.json({ status: 'success', data: { reports } });
  } catch (error) {
    return next(error);
  }
});

router.get('/meta-reports/:id/download', async (req, res, next) => {
  try {
    const record = await prisma.metaAdReport.findUnique({ where: { id: req.params.id } });
    if (!record || !record.filePath) return res.status(404).json({ status: 'error', message: 'Not found' });
    return res.download(record.filePath, basename(record.filePath));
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

// Backups
router.post('/backup', async (_req, res, next) => {
  try {
    const result = await cronService.runBackup();
    res.json({ status: 'success', data: result });
  } catch (error) {
    return next(error);
  }
});

router.get('/backups', async (_req, res, next) => {
  try {
    const backups = await backupService.listBackups();
    res.json({ status: 'success', data: { backups } });
  } catch (error) {
    return next(error);
  }
});

router.get('/backups/:id/download', async (req, res, next) => {
  try {
    const record = await prisma.backup.findUnique({ where: { id: req.params.id } });
    if (!record || record.status !== 'success' || !record.filePath) return res.status(404).json({ status: 'error', message: 'Not found' });
    return res.download(record.filePath, basename(record.filePath));
  } catch (error) {
    return next(error);
  }
});

export default router;
