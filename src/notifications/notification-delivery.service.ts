import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { MailService } from '../mail/mail.service.js';
import { PushService } from './push.service.js';
import { DeviceToken } from './entities/device-token.entity.js';
import { DeliveryChannel, DeliveryStatus } from './enums/delivery.enums.js';

// Percobaan maksimal sebelum pengiriman dianggap GAGAL, dan jeda antar percobaan (menit)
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
  email: string;
  name: string;
}

// Mengirim email/push dari tabel "kotak keluar". Prinsip (materi dosen: jangan ada proses eksternal
// di tengah transaksi): 1) transaksi singkat untuk "mengklaim" baris, 2) kirim DI LUAR transaksi,
// 3) transaksi singkat untuk mencatat hasil. Beberapa salinan aplikasi aman: SKIP LOCKED.
@Injectable()
export class NotificationDeliveryService {
  private readonly logger = new Logger(NotificationDeliveryService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly mail: MailService,
    private readonly push: PushService,
    private readonly config: ConfigService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async handleCron(): Promise<void> {
    if (String(this.config.get('SCHEDULER_ENABLED') ?? 'true') === 'false') return;
    try {
      const count = await this.processDue();
      if (count > 0) this.logger.log(`${count} pengiriman email/push diproses`);
    } catch (error) {
      this.logger.error('Penjadwal pengiriman notifikasi gagal', error instanceof Error ? error.stack : String(error));
    }
  }

  // Mengembalikan jumlah baris yang diproses (dipakai penjadwal dan test)
  async processDue(limit = 50): Promise<number> {
    const rows = await this.claim(limit);
    for (const row of rows) {
      await this.deliver(row);
    }
    return rows.length;
  }

  // Langkah 1: klaim. Baris diberi "sewa" 5 menit (next_attempt_at maju) dan attempts naik,
  // jadi kalau aplikasi mati di tengah jalan, baris tidak hilang: akan dicoba lagi nanti.
  private async claim(limit: number): Promise<ClaimedRow[]> {
    return await this.dataSource.transaction(async (manager) => {
      const result: ClaimedRow[] = await manager.query(
        `WITH due AS (
           SELECT id FROM notification_deliveries
            WHERE status = 'PENDING' AND next_attempt_at <= NOW()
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
                u.email, u.name
           FROM claimed c
           JOIN notifications n ON n.id = c.notification_id
           JOIN users u ON u.id = n.user_id`,
        [limit],
      );
      return result;
    });
  }

  // Langkah 2 (kirim, tanpa transaksi) dan 3 (catat hasil)
  private async deliver(row: ClaimedRow): Promise<void> {
    try {
      if (row.channel === DeliveryChannel.EMAIL) {
        const sent = await this.mail.sendNotification({
          to: row.email,
          name: row.name,
          title: row.title,
          body: row.body,
        });
        await this.finish(row, sent ? DeliveryStatus.SENT : DeliveryStatus.SKIPPED, sent ? null : 'SMTP belum diatur');
        return;
      }

      // PUSH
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
        await this.dataSource.getRepository(DeviceToken).delete(result.invalidTokens.map((token) => ({ token })));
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
        WHERE id = $1`,
      [row.id, status, note],
    );
  }

  // Gagal: jadwalkan ulang dengan jeda yang makin lama. Setelah batas percobaan, tandai FAILED.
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
        WHERE id = $1`,
      [row.id, message, String(delay)],
    );
  }
}
