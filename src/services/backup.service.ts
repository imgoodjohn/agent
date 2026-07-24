import { spawn } from 'child_process';
import { mkdir, readdir, stat, unlink } from 'fs/promises';
import { join } from 'path';
import prisma from '../config/database';
import { logger } from '../utils/logger';

function parseDatabaseUrl(): { host: string; port: string; database: string; user: string; password?: string } {
  const url = process.env.DATABASE_URL || '';
  try {
    const parsed = new URL(url);
    return {
      host: parsed.hostname,
      port: parsed.port || '5432',
      database: parsed.pathname.replace('/', ''),
      user: parsed.username,
      password: parsed.password || undefined,
    };
  } catch {
    return { host: 'localhost', port: '5432', database: 'whatsapp_ai_service', user: 'postgres', password: undefined };
  }
}

export class BackupService {
  async backupDatabase(retentionDays: number = 7): Promise<{ filePath: string; sizeBytes: number; status: string; error?: string }> {
    const dir = join(process.cwd(), 'backups');
    await mkdir(dir, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `backup-${timestamp}.sql`;
    const filePath = join(dir, fileName);

    const { host, port, database, user, password } = parseDatabaseUrl();

    const args = ['-h', host, '-p', port, '-U', user, '-d', database, '-f', filePath, '-F', 'c'];
    const env = { ...process.env } as Record<string, string>;
    if (password) env.PGPASSWORD = password;

    const result = await new Promise<{ status: 'success' | 'failed'; error?: string }>((resolve) => {
      const child = spawn('pg_dump', args, { env });
      let stderr = '';
      child.stderr.on('data', (data) => { stderr += data.toString(); });
      child.on('close', (code) => {
        if (code === 0) resolve({ status: 'success' });
        else resolve({ status: 'failed', error: stderr || `pg_dump exit ${code}` });
      });
      child.on('error', (err) => resolve({ status: 'failed', error: err.message }));
    });

    let sizeBytes = 0;
    if (result.status === 'success') {
      try {
        const info = await stat(filePath);
        sizeBytes = info.size;
      } catch {}
      await this.cleanOldBackups(dir, retentionDays);
    }

    await prisma.backup.create({
      data: {
        filePath,
        sizeBytes,
        status: result.status,
        error: result.error,
      },
    });

    logger.info('Database backup', { filePath, sizeBytes, status: result.status, error: result.error });
    return { filePath, sizeBytes, status: result.status, error: result.error };
  }

  private async cleanOldBackups(dir: string, retentionDays: number) {
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const files = await readdir(dir).catch(() => [] as string[]);
    for (const file of files) {
      const fullPath = join(dir, file);
      try {
        const info = await stat(fullPath);
        if (info.isFile() && info.mtime.getTime() < cutoff) {
          await unlink(fullPath);
        }
      } catch {}
    }
  }

  async listBackups() {
    return prisma.backup.findMany({ orderBy: { createdAt: 'desc' } });
  }
}
