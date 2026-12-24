import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { Booking } from './entities/booking.entity.js';
import { Payment } from './entities/payment.entity.js';
import { PaymentStatus, RefundStatus } from './enums/booking.enums.js';
import { BookingLogsService } from './booking-logs.service.js';
import { MidtransGatewayService } from './midtrans-gateway.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationRefType, NotificationType } from '../notifications/enums/notification-type.enum.js';

// Percobaan refund otomatis per pesanan. Setelah ini refund diserahkan ke Admin (alur manual lama).
export const MAX_REFUND_ATTEMPTS = 3;
// Lamanya "sewa" saat refund sedang diproses. Proses lain melewati pesanan ini selama sewa berlaku.
const LEASE_MINUTES = 5;

export type RefundOutcome = 'REFUNDED' | 'RETRY_LATER' | 'MANUAL_REQUIRED' | 'SKIPPED';

interface Claim {
  bookingId: string;
  bookingCode: string;
  userId: string;
  orderId: string;
  amount: number;
  attempt: number;
}

// Refund otomatis lewat API Midtrans. Sesuai materi dosen (jangan memanggil layanan luar di tengah
// transaksi) prosesnya 3 langkah: 1) transaksi singkat "klaim", 2) panggil Midtrans TANPA transaksi,
// 3) transaksi singkat mencatat hasil. Jika aplikasi mati di antara langkah 2 dan 3, refund_key yang
// tetap sama membuat percobaan ulang aman (Midtrans menolak kunci ganda, uang tidak keluar dua kali).
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly gateway: MidtransGatewayService,
    private readonly logs: BookingLogsService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  // Refund otomatis berjalan sendiri jika Midtrans sungguhan dipakai. Pada mode mock (tes lokal)
  // mati secara bawaan supaya alur "Admin menandai refund" di Postman tidak berebut dengan penjadwal.
  // REFUND_AUTO_ENABLED=true/false menimpa aturan ini.
  get isAutoEnabled(): boolean {
    const explicit = this.config.get<string>('REFUND_AUTO_ENABLED');
    if (explicit !== undefined && explicit !== '') return String(explicit) === 'true';
    return !this.gateway.isMock;
  }

  @Cron('*/5 * * * *')
  async handleCron(): Promise<void> {
    if (String(this.config.get('SCHEDULER_ENABLED') ?? 'true') === 'false') return;
    if (!this.isAutoEnabled) return;

    try {
      const summary = await this.processPending();
      if (summary.total > 0) this.logger.log(`Refund otomatis: ${JSON.stringify(summary)}`);
    } catch (error) {
      this.logger.error('Penjadwal refund gagal', error instanceof Error ? error.stack : String(error));
    }
  }

  async processPending(limit = 20): Promise<Record<RefundOutcome | 'total', number>> {
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM bookings
        WHERE refund_status = 'PENDING'
          AND refund_amount > 0
          AND refund_attempts < $1
          AND (refund_processing_at IS NULL OR refund_processing_at < NOW() - ($2 || ' minutes')::interval)
          AND deleted_at IS NULL
        ORDER BY updated_at ASC
        LIMIT $3`,
      [MAX_REFUND_ATTEMPTS, String(LEASE_MINUTES), limit],
    );

    const summary = { total: rows.length, REFUNDED: 0, RETRY_LATER: 0, MANUAL_REQUIRED: 0, SKIPPED: 0 };
    for (const row of rows) {
      summary[await this.processOne(row.id)] += 1;
    }
    return summary;
  }

  // Satu pesanan. Dipakai penjadwal dan tombol Admin "Proses refund otomatis".
  // Jika gagal, refund_status tetap PENDING supaya Admin bisa menanganinya secara manual.
  async processOne(
    bookingId: string,
    options: { force?: boolean } = {},
  ): Promise<RefundOutcome> {
    const claim = await this.claim(bookingId, options.force === true);
    if (!claim) return 'SKIPPED';

    const result = await this.gateway.refundTransaction({
      orderId: claim.orderId,
      amount: claim.amount,
      reason: `Pembatalan pesanan ${claim.bookingCode}`,
      refundKey: `RF-${claim.bookingCode}`,
    });

    return await this.settle(claim, result.success, result.retryable, result.message);
  }

  // Langkah 1: klaim pesanan untuk diproses. Transaksi singkat untuk mengunci baris agar tidak diproses ganda.
  private async claim(bookingId: string, force = false): Promise<Claim | null> {
    return await this.dataSource.transaction(async (manager) => {
      const booking = await manager
        .getRepository(Booking)
        .findOne({ where: { id: bookingId }, lock: { mode: 'pessimistic_write' } });
      if (!booking) return null;

      if (booking.refundStatus !== RefundStatus.PENDING || !booking.refundAmount || booking.refundAmount <= 0) return null;
      // Saat dipicu manual oleh Admin (force = true), lewati batas MAX_REFUND_ATTEMPTS
      if (!force && booking.refundAttempts >= MAX_REFUND_ATTEMPTS) return null;
      if (booking.refundProcessingAt && Date.now() - booking.refundProcessingAt.getTime() < LEASE_MINUTES * 60_000) {
        return null;
      }

      const payment = await manager
        .getRepository(Payment)
        .findOne({ where: { bookingId, status: PaymentStatus.SETTLEMENT }, order: { paidAt: 'DESC' } });
      if (!payment) return null;

      booking.refundAttempts += 1;
      booking.refundProcessingAt = new Date();
      await manager.getRepository(Booking).save(booking);

      return {
        bookingId,
        bookingCode: booking.bookingCode,
        userId: booking.userId,
        orderId: payment.orderId,
        amount: booking.refundAmount,
        attempt: booking.refundAttempts,
      };
    });
  }

  // Langkah 3: catat hasil
  private async settle(claim: Claim, success: boolean, retryable: boolean, message: string): Promise<RefundOutcome> {
    return await this.dataSource.transaction(async (manager) => {
      const booking = await manager
        .getRepository(Booking)
        .findOne({ where: { id: claim.bookingId }, lock: { mode: 'pessimistic_write' } });
      if (!booking) return 'SKIPPED';

      // Admin sudah menandai selesai secara manual selagi kita menunggu Midtrans: tidak ada yang perlu dicatat
      if (booking.refundStatus !== RefundStatus.PENDING) return 'SKIPPED';

      booking.refundProcessingAt = null;

      if (success) {
        booking.refundStatus = RefundStatus.REFUNDED;
        booking.refundLastError = null;
        await manager.getRepository(Booking).save(booking);
        await manager
          .getRepository(Payment)
          .update({ bookingId: claim.bookingId, status: PaymentStatus.SETTLEMENT }, { status: PaymentStatus.REFUNDED });

        await this.logs.record(manager, {
          bookingId: claim.bookingId,
          fromStatus: booking.status,
          toStatus: booking.status,
          note: `Refund Rp ${claim.amount} dikembalikan otomatis lewat Midtrans`,
        });
        await this.notifications.create(
          {
            userId: claim.userId,
            type: NotificationType.REFUND_UPDATE,
            title: 'Refund selesai',
            body: `Dana Rp ${claim.amount} telah dikembalikan ke metode pembayaran Anda.`,
            refType: NotificationRefType.BOOKING,
            refId: claim.bookingId,
          },
          manager,
        );
        return 'REFUNDED';
      }

      // Gagal. Ditolak permanen, atau percobaan habis -> serahkan ke Admin (refund_status tetap PENDING)
      booking.refundLastError = message.slice(0, 255);
      const giveUp = !retryable || claim.attempt >= MAX_REFUND_ATTEMPTS;
      if (giveUp) booking.refundAttempts = MAX_REFUND_ATTEMPTS;
      await manager.getRepository(Booking).save(booking);

      await this.logs.record(manager, {
        bookingId: claim.bookingId,
        fromStatus: booking.status,
        toStatus: booking.status,
        note: `Refund otomatis gagal (${claim.attempt}/${MAX_REFUND_ATTEMPTS}): ${message}`,
      });

      if (giveUp) {
        const body = booking.refundAccount
          ? `Dana Rp ${claim.amount} akan ditransfer manual oleh Admin ke rekening yang Anda berikan.`
          : `Dana Rp ${claim.amount} akan diproses manual oleh Admin. Admin akan menghubungi Anda untuk meminta rekening tujuan refund.`;

        await this.notifications.create(
          {
            userId: claim.userId,
            type: NotificationType.REFUND_UPDATE,
            title: 'Refund sedang diproses Admin',
            body,
            refType: NotificationRefType.BOOKING,
            refId: claim.bookingId,
          },
          manager,
        );
        return 'MANUAL_REQUIRED';
      }
      return 'RETRY_LATER';
    });
  }
}
