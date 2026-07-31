import nodemailer from 'nodemailer';
import prisma from '../config/database';
import { logger } from '../utils/logger';

export class EmailService {
  async sendMail(to: string, subject: string, text: string, attachments?: { filename: string; path: string }[], html?: string) {
    const config = await prisma.smtpConfig.findFirst({ where: { isActive: true } });
    if (!config) {
      logger.warn('No active SMTP config, email not sent', { to, subject });
      return { sent: false, reason: 'no_smtp_config' };
    }

    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.password,
      },
    });

    const info = await transporter.sendMail({
      from: config.from,
      to,
      subject,
      text,
      html,
      attachments,
    });

    logger.info('Email sent', { to, subject, messageId: info.messageId });
    return { sent: true, messageId: info.messageId };
  }
}
