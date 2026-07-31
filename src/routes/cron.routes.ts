import { Router } from 'express';
import { basename, resolve } from 'path';
import { validate } from 'node-cron';
import { authenticate, authorize } from '../middleware/auth';
import { getCronService } from '../services/cron.service';
import { CronConfigService } from '../services/cronConfig.service';
import { BackupService } from '../services/backup.service';
import prisma from '../config/database';

const router = Router();
const cronService = getCronService();
const backupService = new BackupService();
const cronConfigService = new CronConfigService();

router.use(authenticate);
router.use(authorize('admin'));

// Ensure a DB-stored filePath hasn't been tampered to escape expected directories
const ALLOWED_PATH_PREFIXES = [
  resolve(process.cwd(), 'exports'),
  resolve(process.cwd(), 'reports'),
  resolve(process.cwd(), 'backups'),
  '/tmp',
];
function isSafePath(filePath: string): boolean {
  const abs = resolve(filePath);
  return ALLOWED_PATH_PREFIXES.some((prefix) => abs.startsWith(prefix + '/') || abs === prefix);
}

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

router.post('/run-meta-sync', async (req, res, next) => {
  try {
    const threshold = req.body.threshold;
    const result = await cronService.runMetaSync(threshold);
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

// Cron config management
router.get('/configs', async (_req, res, next) => {
  try {
    const configs = await cronConfigService.list();
    res.json({ status: 'success', data: { configs } });
  } catch (error) {
    return next(error);
  }
});

router.put('/configs/:id', async (req, res, next) => {
  try {
    const { schedule, enabled, threshold, description } = req.body;
    if (schedule !== undefined && !validate(schedule)) {
      return res.status(400).json({ status: 'error', message: 'Invalid cron schedule' });
    }
    const config = await cronConfigService.update(req.params.id, { schedule, enabled, threshold, description });
    res.json({ status: 'success', data: { config } });
  } catch (error) {
    return next(error);
  }
});

router.post('/reload', async (_req, res, next) => {
  try {
    await cronService.reload();
    res.json({ status: 'success', message: 'Cron schedules reloaded' });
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
    if (!isSafePath(record.filePath)) return res.status(400).json({ status: 'error', message: 'Invalid file path' });
    return res.download(record.filePath, basename(record.filePath));
  } catch (error) {
    return next(error);
  }
});

// Meta report
router.post('/meta-report', async (req, res, next) => {
  try {
    const { date, email, rangeDays } = req.body;
    const result = await cronService.runMetaReport(date ? new Date(date) : undefined, email, rangeDays ? parseInt(rangeDays, 10) : undefined);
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
    if (!isSafePath(record.filePath)) return res.status(400).json({ status: 'error', message: 'Invalid file path' });
    return res.download(record.filePath, basename(record.filePath));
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
    if (!isSafePath(record.filePath)) return res.status(400).json({ status: 'error', message: 'Invalid file path' });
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

export default router;
