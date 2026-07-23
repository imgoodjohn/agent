import { PrismaClient } from '@prisma/client';
import { logger } from '../utils/logger';

function buildDatabaseUrl(): string {
  const baseUrl = process.env.DATABASE_URL || '';
  const limit = process.env.DATABASE_CONNECTION_LIMIT || '20';
  const timeout = process.env.DATABASE_STATEMENT_TIMEOUT || '30000';
  if (!baseUrl) return baseUrl;

  const url = new URL(baseUrl);
  if (!url.searchParams.has('connection_limit')) {
    url.searchParams.set('connection_limit', limit);
  }
  if (!url.searchParams.has('statement_timeout')) {
    url.searchParams.set('statement_timeout', timeout);
  }
  return url.toString();
}

const prisma = new PrismaClient({
  datasources: { db: { url: buildDatabaseUrl() } },
  log: process.env.NODE_ENV === 'development'
    ? ['query', 'error', 'warn']
    : ['error'],
});

// Graceful shutdown
process.once('beforeExit', async () => {
  await prisma.$disconnect();
  logger.info('Database connection closed');
});

export default prisma;
