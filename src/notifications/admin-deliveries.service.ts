import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DeliveryQueryDto } from './dto/delivery-query.dto.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { paginate } from '../common/utils/paginate.util.js';
import { returningRows } from '../common/utils/sql.util.js';

const MAX_BULK_RETRY = 500;

// Pemantauan pengiriman email/push untuk Admin: melihat yang gagal/dilewati dan mengirim ulang.
@Injectable()
export class AdminDeliveriesService {
  constructor(private readonly dataSource: DataSource) {}

  async summary() {
    const rows: { channel: string; status: string; c: number }[] = await this.dataSource.query(
      `SELECT channel, status, COUNT(*)::int AS c FROM notification_deliveries GROUP BY channel, status`,
    );
    const result: Record<string, Record<string, number>> = {
      EMAIL: { PENDING: 0, SENT: 0, FAILED: 0, SKIPPED: 0 },
      PUSH: { PENDING: 0, SENT: 0, FAILED: 0, SKIPPED: 0 },
    };
    for (const row of rows) result[row.channel][row.status] = Number(row.c);
    return result;
  }

  async list(query: DeliveryQueryDto) {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (query.status) { params.push(query.status); conditions.push(`d.status = $${params.length}`); }
    if (query.channel) { params.push(query.channel); conditions.push(`d.channel = $${params.length}`); }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const [{ total }]: { total: number }[] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS total FROM notification_deliveries d ${where}`,
      params,
    );
    const rows: Record<string, unknown>[] = await this.dataSource.query(
      `SELECT d.id, d.channel, d.status, d.attempts, d.last_error, d.next_attempt_at, d.sent_at, d.created_at,
              n.type, n.title, u.id AS user_id, u.email, u.name
         FROM notification_deliveries d
         JOIN notifications n ON n.id = d.notification_id
         JOIN users u ON u.id = n.user_id
         ${where}
        ORDER BY d.created_at DESC, d.id ASC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.limit, (query.page - 1) * query.limit],
    );

    return paginate(
      rows.map((r) => ({
        id: r.id, channel: r.channel, status: r.status, attempts: r.attempts, lastError: r.last_error,
        nextAttemptAt: r.next_attempt_at, sentAt: r.sent_at, createdAt: r.created_at,
        notification: { type: r.type, title: r.title },
        recipient: { id: r.user_id, name: r.name, email: r.email },
      })),
      total,
      query.page,
      query.limit,
    );
  }

  // Kirim ulang satu pengiriman yang GAGAL atau DILEWATI (mis. SMTP/Firebase baru diaktifkan)
  async retry(id: string) {
    const rows = returningRows<{ id: string }>(
      await this.dataSource.query(
        `UPDATE notification_deliveries
            SET status = 'PENDING', attempts = 0, last_error = NULL, next_attempt_at = NOW()
          WHERE id = $1 AND status IN ('FAILED', 'SKIPPED')
        RETURNING id`,
        [id],
      ),
    );
    if (rows.length === 0) {
      const exists = await this.dataSource.query(`SELECT status FROM notification_deliveries WHERE id = $1`, [id]);
      if (exists.length === 0) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Pengiriman tidak ditemukan');
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, `Pengiriman berstatus ${exists[0].status} tidak perlu dikirim ulang`);
    }
    return { message: 'Pengiriman dijadwalkan ulang', id };
  }

  // Kirim ulang semua yang FAILED (maksimal 500 sekali jalan)
  async retryAllFailed() {
    const rows = returningRows<{ id: string }>(
      await this.dataSource.query(
        `UPDATE notification_deliveries
            SET status = 'PENDING', attempts = 0, last_error = NULL, next_attempt_at = NOW()
          WHERE id IN (SELECT id FROM notification_deliveries WHERE status = 'FAILED' ORDER BY created_at LIMIT $1)
        RETURNING id`,
        [MAX_BULK_RETRY],
      ),
    );
    return { message: `${rows.length} pengiriman dijadwalkan ulang`, count: rows.length };
  }
}
