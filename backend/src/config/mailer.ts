import nodemailer, { Transporter } from 'nodemailer';
import { env } from './env';
import { logger } from '../utils/logger';

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!env.email.smtpHost) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.email.smtpHost,
      port: env.email.smtpPort,
      secure: env.email.smtpPort === 465,
      auth: env.email.smtpUser ? { user: env.email.smtpUser, pass: env.email.smtpPassword } : undefined,
    });
  }
  return transporter;
}

/**
 * Sends a plain-text email over SMTP. With no SMTP_HOST (local development) the
 * email is written to the log instead, so sign-in still works without a mail account.
 */
export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  const client = getTransporter();
  if (!client) {
    if (env.nodeEnv === 'production') {
      throw new Error('SMTP_HOST is not configured');
    }
    logger.warn(`Email not configured. Would send to ${to}: "${subject}"\n${text}`);
    return;
  }
  await client.sendMail({ from: env.email.from, to, subject, text });
}
