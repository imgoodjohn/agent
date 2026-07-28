import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/auth';
import { getWhatsAppHealthService } from '../services/whatsappHealth.service';
import { logger } from '../utils/logger';

const router = Router();

// GET /api/health/whatsapp — 获取当前健康状态
router.get('/whatsapp', authenticate, async (_req: Request, res: Response) => {
  try {
    const svc = getWhatsAppHealthService();
    const status = await svc.getLatestStatus();
    res.json({ success: true, data: status });
  } catch (error: any) {
    logger.error('Failed to get WhatsApp health status', { error: error.message });
    res.status(500).json({ success: false, error: error.message });
  }
});

// GET /api/health/whatsapp/logs — 查询历史异常日志
router.get('/whatsapp/logs', authenticate, async (req: Request, res: Response) => {
  try {
    const { startDate, endDate, limit } = req.query;
    const svc = getWhatsAppHealthService();
    const logs = await svc.getHealthLogs({
      startDate: startDate ? new Date(startDate as string) : undefined,
      endDate: endDate ? new Date(endDate as string) : undefined,
      limit: limit ? parseInt(limit as string, 10) : 100,
    });
    res.json({ success: true, data: logs });
  } catch (error: any) {
    logger.error('Failed to get WhatsApp health logs', { error: error.message });
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/health/whatsapp/trigger — 手动触发一次检测
router.post('/whatsapp/trigger', authenticate, async (_req: Request, res: Response) => {
  try {
    const svc = getWhatsAppHealthService();
    const result = await svc.runHealthCheck();
    res.json({ success: true, data: result });
  } catch (error: any) {
    logger.error('Failed to trigger WhatsApp health check', { error: error.message });
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
