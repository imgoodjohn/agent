import express, { Application } from 'express';
import { createServer } from 'http';
import { join } from 'path';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import { errorHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { rateLimiter } from './middleware/rateLimiter';
import { logger } from './utils/logger';
import { initializeI18n } from './utils/i18n';
import { initializeWebSocket } from './services/websocket.service';
import { getCronService } from './services/cron.service';
import { loadSystemConfig, getEnv } from './config/system';
import { ensureKnowledgeBaseIndexes } from './services/knowledgeBase.service';
import { seedDefaultWorkflows } from './services/workflow.service';
import cluster from 'cluster';

// Import routes
import conversationRoutes from './routes/conversation.routes';
import messageRoutes from './routes/message.routes';
import orderRoutes from './routes/order.routes';
import productRoutes from './routes/product.routes';
import configRoutes from './routes/config.routes';
import authRoutes from './routes/auth.routes';
import inboxRoutes from './routes/inbox.routes';
import aiRoutes from './routes/ai.routes';
import customerRoutes from './routes/customer.routes';
import knowledgeRoutes from './routes/knowledge.routes';
import knowledgeBaseRoutes from './routes/knowledgeBase.routes';
import settingsRoutes from './routes/settings.routes';
import whatsappRoutes from './routes/whatsapp.routes';
import translationRoutes from './routes/translation.routes';
import metaRoutes from './routes/meta.routes';
import workflowRoutes from './routes/workflow.routes';
import tagRoutes from './routes/tag.routes';
import cronRoutes from './routes/cron.routes';
import userRoutes from './routes/user.routes';
import healthRoutes from './routes/health.routes';

dotenv.config();

const app: Application = express();
const server = createServer(app);
const PORT = process.env.PORT || 3000;

// Initialize i18n
initializeI18n();

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      connectSrc: ["'self'", 'ws:', 'wss:'],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
    },
  },
}));
app.use(cors({
  origin: (origin, callback) => {
    const raw = getEnv('CORS_ORIGIN') || getEnv('FRONTEND_URL') || getEnv('ALLOWED_ORIGINS') || '';
    const allowed = raw.split(',').map((o) => o.trim()).filter(Boolean);
    if (!origin || allowed.length === 0 || allowed.includes(origin)) {
      return callback(null, true);
    }
    callback(new Error(`CORS origin not allowed: ${origin}`), false);
  },
  credentials: true,
}));
app.use(rateLimiter);

// WhatsApp webhook needs raw body for signature verification
app.use('/api/whatsapp/webhook', (req, _res, next) => {
  if (req.headers['content-type']?.includes('application/json')) {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks);
      (req as any).rawBody = rawBody;
      try {
        (req as any).body = JSON.parse(rawBody.toString('utf8'));
      } catch {
        (req as any).body = {};
      }
      next();
    });
    req.on('error', next);
  } else {
    next();
  }
});

// Body parsing middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 静态文件服务（用于音频播放）
app.use('/uploads', express.static(join(process.cwd(), 'uploads')));

// Request logging
app.use(requestLogger);

// Health check endpoint
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/inbox', inboxRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/translate', translationRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/products', productRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/knowledge', knowledgeRoutes);
app.use('/api/knowledge-base', knowledgeBaseRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/config', configRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/workflows', workflowRoutes);
app.use('/api/tags', tagRoutes);
app.use('/api/cron', cronRoutes);
app.use('/api/users', userRoutes);
app.use('/api/health', healthRoutes);

// Serve frontend static files (single app, no CORS needed)
const frontendDist = join(process.cwd(), 'frontend', 'dist');
app.use(express.static(frontendDist));
app.get('*', (req, res, next) => {
  // API / WebSocket paths should not be handled by SPA fallback
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
    return next();
  }
  res.sendFile(join(frontendDist, 'index.html'));
});

// Error handling middleware (must be last)
app.use(errorHandler);

// Start server (skip listening in test mode so supertest can bind its own port)
if (process.env.NODE_ENV !== 'test') {
  (async () => {
    await loadSystemConfig();
    initializeWebSocket(server);

    const cronService = getCronService();

    if (process.env.CLUSTER_WORKERS && cluster.isPrimary) {
      const workers = parseInt(process.env.CLUSTER_WORKERS || '1');
      await cronService.start();
      logger.info('Cron jobs started on primary');
      logger.info(`Primary ${process.pid} starting ${workers} workers`);
      for (let i = 0; i < workers; i++) {
        cluster.fork();
      }
      cluster.on('exit', (worker) => {
        logger.error(`Worker ${worker.process.pid} died, restarting...`);
        cluster.fork();
      });
    } else if (process.env.CLUSTER_WORKERS && cluster.isWorker) {
      server.listen(PORT, () => {
        logger.info(`Worker ${process.pid} running on port ${PORT}`);
      });
    } else {
      await ensureKnowledgeBaseIndexes();
      await seedDefaultWorkflows();
      await cronService.start();
      logger.info('Cron jobs started');
      server.listen(PORT, () => {
        logger.info(`Server running on port ${PORT} in ${process.env.NODE_ENV} mode`);
        logger.info('WebSocket server initialized');
      });
    }
  })();
}

export default app;
