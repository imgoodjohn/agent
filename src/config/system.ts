import prisma from './database';

export const PROTECTED_SYSTEM_KEYS = new Set(['JWT_SECRET', 'DATABASE_URL']);

export async function loadSystemConfig(): Promise<void> {
  try {
    const allowed = new Set(SYSTEM_CONFIG_KEYS);
    const rows = await prisma.systemConfig.findMany();
    for (const row of rows) {
      if (!allowed.has(row.key)) continue; // ignore unrecognised keys written to the DB
      if (PROTECTED_SYSTEM_KEYS.has(row.key)) continue; // never override protected keys from DB at runtime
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
    if (PROTECTED_SYSTEM_KEYS.has(key)) continue; // protected keys cannot be changed at runtime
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
  'CORS_ORIGIN',
  'ALLOWED_ORIGINS',
  'NODE_ENV',
  'PORT',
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
  'EMAIL_PROVIDER',
  'EMAIL_FROM',
  'EMAIL_API_KEY',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASS',
  'STORAGE_TYPE',
  'STORAGE_PATH',
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_ACCESS_KEY',
  'S3_SECRET_KEY',
  'S3_REGION',
  'META_GRAPH_API_URL',
  'WHATSAPP_API_VERSION',
  'WHATSAPP_QUEUE_CONCURRENCY',
  'WHATSAPP_MESSAGE_MERGE_WINDOW_MS',
  'ADMIN_EMAIL',
  'BACKUP_RETENTION_DAYS',
  'RATE_LIMIT_WINDOW_MS',
  'RATE_LIMIT_MAX_REQUESTS',
  'DEBUG_MODE',
  'CLUSTER_WORKERS',
  'WORKFLOW_ENABLED',
];
