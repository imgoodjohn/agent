import axios, { AxiosError } from 'axios';
import prisma from '../config/database';
import { logger } from '../utils/logger';
import { EmailService } from './email.service';
import { alertEmail } from '../utils/emailTemplates';
import { getWebSocketService } from './websocket.service';

export type HealthStatus = 'ok' | 'degraded' | 'down';
export type FaultType = 'meta_global' | 'vps_network' | 'account_rate_limit' | 'permission_ban';

export interface HealthCheckResult {
  status: HealthStatus;
  faultType?: FaultType;
  errorCode?: string;
  errorMessage?: string;
  responseTime?: number;
}

// How long a fault must persist before sending an alert email (ms)
const ALERT_THRESHOLD_MS = 5 * 60 * 1000;

export class WhatsAppHealthService {
  private emailService = new EmailService();
  private lastAlertFaultAt: Date | null = null;

  async runHealthCheck(): Promise<HealthCheckResult> {
    const config = await prisma.integrationConfig.findFirst({ where: { isActive: true } });
    if (!config?.whatsappAccessToken || !config?.whatsappPhoneNumberId) {
      return { status: 'ok' }; // not configured yet, skip silently
    }

    const start = Date.now();
    let result: HealthCheckResult;

    try {
      await axios.get(
        `https://graph.facebook.com/v18.0/${config.whatsappPhoneNumberId}`,
        {
          headers: { Authorization: `Bearer ${config.whatsappAccessToken}` },
          timeout: 10000,
        }
      );
      result = { status: 'ok', responseTime: Date.now() - start };
    } catch (err: any) {
      const responseTime = Date.now() - start;
      result = { ...this.classifyError(err), responseTime };
    }

    await this.persistResult(result);
    await this.maybeAlert(result);

    // Broadcast to all connected clients so the UI can update the banner
    const ws = getWebSocketService();
    ws?.broadcastHealthStatus(result.status, result.faultType, result.errorMessage);

    return result;
  }

  private classifyError(err: AxiosError | any): Omit<HealthCheckResult, 'responseTime'> {
    if (!err.response) {
      // Network-level failure (timeout, DNS, ECONNREFUSED, etc.)
      return {
        status: 'down',
        faultType: 'vps_network',
        errorMessage: err.message,
      };
    }

    const code: number = err.response?.data?.error?.code;
    const subcode: number = err.response?.data?.error?.error_subcode;
    const message: string = err.response?.data?.error?.message || err.message;
    const httpStatus: number = err.response?.status;

    // Meta rate limit / account limit errors
    if (code === 130429 || code === 131048 || code === 4 || subcode === 2534015) {
      return {
        status: 'degraded',
        faultType: 'account_rate_limit',
        errorCode: String(code),
        errorMessage: message,
      };
    }

    // Permission / ban errors
    if (code === 10 || code === 200 || code === 190 || httpStatus === 401 || httpStatus === 403) {
      return {
        status: 'down',
        faultType: 'permission_ban',
        errorCode: String(code || httpStatus),
        errorMessage: message,
      };
    }

    // 5xx from Meta → upstream global issue
    if (httpStatus && httpStatus >= 500) {
      return {
        status: 'down',
        faultType: 'meta_global',
        errorCode: String(httpStatus),
        errorMessage: message,
      };
    }

    return {
      status: 'degraded',
      faultType: 'vps_network',
      errorCode: String(code || httpStatus || 'unknown'),
      errorMessage: message,
    };
  }

  private async persistResult(result: HealthCheckResult): Promise<void> {
    try {
      // If status recovered, mark the latest open fault as resolved and reset alert tracking
      if (result.status === 'ok') {
        const lastFault = await prisma.whatsAppHealthLog.findFirst({
          where: { status: { not: 'ok' }, resolvedAt: null },
          orderBy: { createdAt: 'desc' },
        });
        if (lastFault) {
          await prisma.whatsAppHealthLog.update({
            where: { id: lastFault.id },
            data: { resolvedAt: new Date() },
          });
        }
        this.lastAlertFaultAt = null;
      }

      await prisma.whatsAppHealthLog.create({
        data: {
          status: result.status,
          faultType: result.faultType,
          errorCode: result.errorCode,
          errorMessage: result.errorMessage,
          responseTime: result.responseTime,
        },
      });
    } catch (error: any) {
      logger.error('Failed to persist health check result', { error: error.message });
    }
  }

  private async maybeAlert(result: HealthCheckResult): Promise<void> {
    if (result.status === 'ok') return;

    try {
      const since = new Date(Date.now() - ALERT_THRESHOLD_MS);
      // Find the earliest still-unresolved fault in the last 5 minutes
      const ongoingFaults = await prisma.whatsAppHealthLog.findMany({
        where: { status: { not: 'ok' }, createdAt: { gte: since }, resolvedAt: null },
        orderBy: { createdAt: 'asc' },
        take: 1,
      });

      if (ongoingFaults.length === 0) return;
      const firstFault = ongoingFaults[0];

      // Only alert once the earliest fault is at least 5 minutes old
      const faultDuration = Date.now() - firstFault.createdAt.getTime();
      if (faultDuration < ALERT_THRESHOLD_MS) return;

      // Avoid repeated emails for the same fault period
      if (this.lastAlertFaultAt && this.lastAlertFaultAt.getTime() >= firstFault.createdAt.getTime()) {
        return;
      }

      const adminEmail = process.env.ADMIN_EMAIL || 'admin@example.com';
      const faultLabel = this.faultLabel(result.faultType);
      const durationMinutes = Math.round(faultDuration / 60000);
      const detectedAt = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' });
      const text = `WhatsApp API 故障告警\n故障类型：${faultLabel}\n错误码：${result.errorCode || '-'}\n错误信息：${result.errorMessage || '-'}\n检测时间：${detectedAt}\n故障已持续 ${durationMinutes} 分钟，请尽快排查。`;
      const html = alertEmail({ faultLabel, faultType: result.faultType, errorCode: result.errorCode, errorMessage: result.errorMessage, durationMinutes, detectedAt });
      await this.emailService.sendMail(adminEmail, `[WhatsApp API 告警] ${faultLabel}`, text, undefined, html);
      this.lastAlertFaultAt = firstFault.createdAt;
      logger.warn('WhatsApp health alert email sent', { faultType: result.faultType, adminEmail, faultDurationMs: faultDuration });
    } catch (error: any) {
      logger.error('Failed to send health alert email', { error: error.message });
    }
  }

  private faultLabel(faultType?: FaultType): string {
    switch (faultType) {
      case 'meta_global': return 'Meta WhatsApp 官方服务全局故障';
      case 'vps_network': return 'VPS 网络/链路异常';
      case 'account_rate_limit': return '账号限流，消息暂时无法发送';
      case 'permission_ban': return '账号权限封禁';
      default: return '未知故障';
    }
  }

  async getLatestStatus(): Promise<HealthCheckResult | null> {
    const log = await prisma.whatsAppHealthLog.findFirst({
      orderBy: { createdAt: 'desc' },
    });
    if (!log) return null;
    return {
      status: log.status as HealthStatus,
      faultType: log.faultType as FaultType | undefined,
      errorCode: log.errorCode || undefined,
      errorMessage: log.errorMessage || undefined,
      responseTime: log.responseTime || undefined,
    };
  }

  async getHealthLogs(filters: { startDate?: Date; endDate?: Date; limit?: number } = {}): Promise<any[]> {
    const { startDate, endDate, limit = 100 } = filters;
    return prisma.whatsAppHealthLog.findMany({
      where: {
        ...(startDate && { createdAt: { gte: startDate } }),
        ...(endDate && { createdAt: { lte: endDate } }),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}

// Singleton
let instance: WhatsAppHealthService | null = null;
export function getWhatsAppHealthService(): WhatsAppHealthService {
  if (!instance) instance = new WhatsAppHealthService();
  return instance;
}
