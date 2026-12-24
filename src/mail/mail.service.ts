import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { buildOtpEmail } from './templates/otp-email.template.js';
import { buildNotificationEmail } from './templates/notification-email.template.js';
import { maskEmail } from '../common/utils/text.util.js';

export interface SendOtpInput {
  to: string;
  name: string;
  otp: string;
  expiresMinutes: number;
}

const SMTP_CONNECTION_TIMEOUT_MS = 10_000;
const SMTP_GREETING_TIMEOUT_MS = 10_000;
const SMTP_SOCKET_TIMEOUT_MS = 15_000;

@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;

  constructor(private readonly config: ConfigService) {}

  onModuleDestroy(): void {
    this.transporter?.close();
    this.transporter = null;
  }

  // SMTP dianggap siap jika MAIL_HOST terisi (non-kosong)
  get isConfigured(): boolean {
    return !!this.config.get<string>('MAIL_HOST')?.trim();
  }

  private getTransporter(): Transporter | null {
    if (!this.isConfigured) return null;

    if (!this.transporter) {
      const host = this.config.get<string>('MAIL_HOST')!.trim();
      const rawPort = Number(this.config.get('MAIL_PORT') ?? 587);
      const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 587;
      const user = this.config.get<string>('MAIL_USER')?.trim();
      const pass = this.config.get<string>('MAIL_PASSWORD');

      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: String(this.config.get('MAIL_SECURE') ?? 'false') === 'true',
        auth: user ? { user, pass } : undefined,
        connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
        greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
        socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
      });
    }
    return this.transporter;
  }

  async sendResetOtp(input: SendOtpInput): Promise<boolean> {
    const transporter = this.getTransporter();

    if (!transporter) {
      this.logger.warn('MAIL_HOST belum diisi, email OTP tidak dikirim');
      return false;
    }

    const { subject, text, html } = buildOtpEmail(input);

    try {
      await transporter.sendMail({
        from: this.config.get<string>('MAIL_FROM') ?? 'Tripzy <no-reply@tripzy.local>',
        to: input.to,
        subject,
        text,
        html,
      });
      return true;
    } catch (error) {
      this.logger.error(
        `Gagal mengirim email OTP ke ${maskEmail(input.to)}`,
        error instanceof Error ? error.stack : String(error),
      );
      return false;
    }
  }

  async sendNotification(input: { to: string; name: string; title: string; body: string | null }): Promise<boolean> {
    const transporter = this.getTransporter();
    if (!transporter) return false;

    const { subject, text, html } = buildNotificationEmail(input);
    await transporter.sendMail({
      from: this.config.get<string>('MAIL_FROM') ?? 'Tripzy <no-reply@tripzy.local>',
      to: input.to,
      subject,
      text,
      html,
    });
    return true;
  }
}