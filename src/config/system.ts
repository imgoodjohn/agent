import prisma from './database';

export async function loadSystemConfig(): Promise<void> {
  try {
    const rows = await prisma.systemConfig.findMany();
    for (const row of rows) {
      const value = typeof row.value === 'string' ? row.value : JSON.stringify(row.value);
      process.env[row.key] = value;
    }
  } catch (error: any) {
    // System config table may not exist during initial setup
    console.warn('Failed to load system config:', error.message);
  }
}

export async function saveSystemConfig(updates: Record<string, string>): Promise<void> {
  for (const [key, value] of Object.entries(updates)) {
    process.env[key] = value;
    await prisma.systemConfig.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  }
}

export function getEnv(key: string, fallback?: string): string | undefined {
  return process.env[key] ?? fallback;
}

export const SYSTEM_CONFIG_KEYS = [
  'NODE_ENV',
  'PORT',
  'API_BASE_URL',
  'DATABASE_URL',
  'DATABASE_CONNECTION_LIMIT',
  'DATABASE_STATEMENT_TIMEOUT',
  'JWT_SECRET',
  'JWT_EXPIRES_IN',
  'BCRYPT_ROUNDS',
  'OPENAI_API_KEY',
  'OPENAI_MODEL',
  'OPENAI_BASE_URL',
  'OPENAI_AUDIO_MODEL',
  'EXTERNAL_API_NAME',
  'EXTERNAL_API_BASE_URL',
  'EXTERNAL_API_KEY',
  'EMAIL_PROVIDER',
  'EMAIL_FROM',
  'EMAIL_API_KEY',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASS',
  'STORAGE_TYPE',
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_ACCESS_KEY',
  'S3_SECRET_KEY',
  'S3_REGION',
  'STORAGE_PATH',
  'META_ACCESS_TOKEN',
  'META_PHONE_NUMBER_ID',
  'META_WEBHOOK_VERIFY_TOKEN',
  'META_APP_SECRET',
  'META_GRAPH_API_URL',
  'FRONTEND_URL',
  'ADMIN_EMAIL',
  'RATE_LIMIT_WINDOW_MS',
  'RATE_LIMIT_MAX_REQUESTS',
  'CONFIG_ENCRYPTION_KEY',
  'DEBUG_MODE',
  'ENABLE_AUDIT_LOG',
  'WHATSAPP_QUEUE_CONCURRENCY',
  'WHATSAPP_MESSAGE_MERGE_WINDOW_MS',
  'WHATSAPP_API_VERSION',
  'CLUSTER_WORKERS',
  'WORKFLOW_ENABLED',
];
