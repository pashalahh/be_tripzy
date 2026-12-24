import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, In } from 'typeorm';
import { MailService } from '../mail/mail.service.js';
import { PushService } from './push.service.js';
import { DeviceToken } from './entities/device-token.entity.js';
import { DeliveryChannel, DeliveryStatus } from './enums/delivery.enums.js';

export const MAX_DELIVERY_ATTEMPTS = 5;
const BACKOFF_MINUTES = [1, 5, 15, 60, 180];

interface ClaimedRow {
  id: string;
  channel: DeliveryChannel;
  attempts: number;
  notification_id: string;
  user_id: string;
  type: string;
  title: string;
  body: string | null;
  ref_type: string | null;
  ref_id: string | null;
  email: string | null;
  name: string | null;
  is_active: boolean | null;
  deleted_at: Date | null;
}

@Injectable()
export class NotificationDeliveryService {
  private readonly logger = new Logger(NotificationDeliveryService.name);
  private isRunning = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly mail: MailService,
    private readonly push: PushService,
    private readonly config: ConfigService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async handleCron(): Promise<void> {
    if (String(this.config.get('SCHEDULER_ENABLED') ?? 'true') === 'false') return;
    if (this.isRunning) return;

    this.isRunning = true;
    try {
      const count = await this.processDue();
      if (count > 0) this.logger.log(`${count} pengiriman email/push diproses`);
    } catch (error) {
      this.logger.error('Penjadwal pengiriman notifikasi gagal', error instanceof Error ? error.stack : String(error));
    } finally {
      this.isRunning = false;
    }
  }

  async processDue(limit = 50): Promise<number> {
    const rows = await this.claim(limit);
    for (const row of rows) {
      await this.deliver(row);
    }
    return rows.length;
  }

  private async claim(limit: number): Promise<ClaimedRow[]> {
    return await this.dataSource.transaction(async (manager) => {
      const result: ClaimedRow[] = await manager.query(
        `WITH exhausted AS (
           UPDATE notification_deliveries
              SET status = 'FAILED',
                  last_error = COALESCE(last_error, 'Batas percobaan terlampaui')
            WHERE status = 'PENDING' AND attempts >= $2 AND next_attempt_at <= NOW()
         ), due AS (
           SELECT id FROM notification_deliveries
            WHERE status = 'PENDING' AND attempts < $2 AND next_attempt_at <= NOW()
            ORDER BY next_attempt_at ASC
            LIMIT $1
            FOR UPDATE SKIP LOCKED
         ), claimed AS (
           UPDATE notification_deliveries d
              SET attempts = d.attempts + 1,
                  next_attempt_at = NOW() + INTERVAL '5 minutes'
             FROM due
            WHERE d.id = due.id
        RETURNING d.id, d.channel, d.attempts, d.notification_id
         )
         SELECT c.id, c.channel, c.attempts, c.notification_id,
                n.user_id, n.type, n.title, n.body, n.ref_type, n.ref_id,
                u.email, u.name, u.is_active, u.deleted_at
           FROM claimed c
           JOIN notifications n ON n.id = c.notification_id
           LEFT JOIN users u ON u.id = n.user_id`,
        [limit, MAX_DELIVERY_ATTEMPTS],
      );
      return result;
    });
  }

  private async deliver(row: ClaimedRow): Promise<void> {
    try {
      // Jangan kirim email/push ke akun yang sudah dihapus (soft-delete) atau dinonaktifkan
      if (row.deleted_at || row.is_active === false || !row.email) {
        await this.finish(row, DeliveryStatus.SKIPPED, 'Akun pengguna tidak aktif atau telah dihapus');
        return;
      }

      if (row.channel === DeliveryChannel.EMAIL) {
        const sent = await this.mail.sendNotification({
          to: row.email,
          name: row.name ?? 'Pengguna',
          title: row.title,
          body: row.body,
        });
        await this.finish(row, sent ? DeliveryStatus.SENT : DeliveryStatus.SKIPPED, sent ? null : 'SMTP belum diatur');
        return;
      }

      if (!this.push.isConfigured) {
        await this.finish(row, DeliveryStatus.SKIPPED, 'Firebase belum diatur');
        return;
      }

      const tokens = (
        await this.dataSource.getRepository(DeviceToken).find({ where: { userId: row.user_id }, select: { token: true } })
      ).map((item) => item.token);

      if (tokens.length === 0) {
        await this.finish(row, DeliveryStatus.SKIPPED, 'Pengguna belum punya perangkat terdaftar');
        return;
      }

      const result = await this.push.send(tokens, {
        title: row.title,
        body: row.body,
        data: {
          type: row.type,
          ...(row.ref_type ? { refType: row.ref_type } : {}),
          ...(row.ref_id ? { refId: row.ref_id } : {}),
        },
      });

      if (result.invalidTokens.length > 0) {
        await this.dataSource.getRepository(DeviceToken).delete({ token: In(result.invalidTokens) });
      }

      if (result.sent === 0) {
        if ((result.transientFailures ?? 0) > 0) {
          throw new Error(`Semua push (${result.transientFailures}) gagal karena error sementara FCM`);
        }
        await this.finish(row, DeliveryStatus.SKIPPED, 'Semua token perangkat tidak berlaku');
        return;
      }

      await this.finish(row, DeliveryStatus.SENT, null);
    } catch (error) {
      await this.fail(row, error);
    }
  }

  private async finish(row: ClaimedRow, status: DeliveryStatus, note: string | null): Promise<void> {
    await this.dataSource.query(
      `UPDATE notification_deliveries
          SET status = $2::varchar, last_error = $3::varchar,
              sent_at = CASE WHEN $2::varchar = 'SENT' THEN NOW() ELSE sent_at END
        WHERE id = $1 AND status = 'PENDING'`,
      [row.id, status, note],
    );
  }

  private async fail(row: ClaimedRow, error: unknown): Promise<void> {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 255);
    this.logger.warn(`Pengiriman ${row.channel} ke ${row.user_id} gagal (percobaan ${row.attempts}): ${message}`);

    if (row.attempts >= MAX_DELIVERY_ATTEMPTS) {
      await this.finish(row, DeliveryStatus.FAILED, message);
      return;
    }
    const delay = BACKOFF_MINUTES[Math.min(row.attempts, BACKOFF_MINUTES.length) - 1];
    await this.dataSource.query(
      `UPDATE notification_deliveries
          SET last_error = $2::varchar, next_attempt_at = NOW() + ($3::text || ' minutes')::interval
        WHERE id = $1 AND status = 'PENDING'`,
      [row.id, message, String(delay)],
    );
  }
}