import { Injectable, Logger } from '@nestjs/common';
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

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;

  constructor(private readonly config: ConfigService) {}

  // SMTP dianggap siap jika MAIL_HOST diisi
  get isConfigured(): boolean {
    return !!this.config.get<string>('MAIL_HOST');
  }

  // Koneksi SMTP dibuat sekali saat pertama dipakai, lalu dipakai ulang
  private getTransporter(): Transporter | null {
    if (!this.isConfigured) return null;

    if (!this.transporter) {
      const user = this.config.get<string>('MAIL_USER');
      const pass = this.config.get<string>('MAIL_PASSWORD');

      this.transporter = nodemailer.createTransport({
        host: this.config.get<string>('MAIL_HOST'),
        port: Number(this.config.get('MAIL_PORT') ?? 587),
        // true = port 465 (SSL langsung). false = port 587/1025 (STARTTLS atau tanpa enkripsi)
        secure: String(this.config.get('MAIL_SECURE') ?? 'false') === 'true',
        auth: user ? { user, pass } : undefined,
      });
    }
    return this.transporter;
  }

  // Mengirim OTP reset password. TIDAK PERNAH melempar error: kegagalan kirim email
  // hanya masuk log, supaya respons forgot-password tetap sama untuk semua email
  // (kalau error terlihat, penyerang bisa menebak email mana yang terdaftar).
  // Hasil true/false hanya dipakai untuk test.
  async sendResetOtp(input: SendOtpInput): Promise<boolean> {
    const transporter = this.getTransporter();

    if (!transporter) {
      // OTP sengaja TIDAK dicetak di sini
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

  // Email notifikasi umum. Berbeda dengan OTP, di sini kegagalan DILEMPAR ke pemanggil
  // (penjadwal pengiriman) supaya bisa dicoba ulang. Mengembalikan false jika SMTP belum diatur.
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
