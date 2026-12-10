import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, In } from 'typeorm';
import { Booking } from './entities/booking.entity.js';
import { Payment } from './entities/payment.entity.js';
import { BookingStatus, PaymentStatus } from './enums/booking.enums.js';
import { BookingLogsService } from './booking-logs.service.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationRefType, NotificationType } from '../notifications/enums/notification-type.enum.js';

// "Hangus otomatis": pesanan yang tidak dibayar dalam batas waktu diubah menjadi EXPIRED.
//
// Penting: kursi SUDAH kembali tersedia begitu batas waktu lewat (lihat TripSeatsService, yang
// membandingkan expires_at dengan jam database). Penjadwal ini hanya merapikan status,
// mencatat log, dan mengirim notifikasi. Jika penjadwal telat atau mati, kursi tetap tidak tertahan.
@Injectable()
export class BookingExpiryService {
  private readonly logger = new Logger(BookingExpiryService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly logs: BookingLogsService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async handleCron(): Promise<void> {
    // Dimatikan lewat SCHEDULER_ENABLED=false (mis. saat menjalankan beberapa salinan aplikasi
    // dan hanya satu yang boleh menjalankan penjadwal).
    if (String(this.config.get('SCHEDULER_ENABLED') ?? 'true') === 'false') return;

    try {
      const count = await this.expireDueBookings();
      if (count > 0) this.logger.log(`${count} pesanan dihanguskan (lewat batas pembayaran)`);
    } catch (error) {
      this.logger.error('Penjadwal hangus gagal', error instanceof Error ? error.stack : String(error));
    }
  }

  // Mengembalikan jumlah pesanan yang dihanguskan. Dipanggil penjadwal dan test.
  async expireDueBookings(limit = 200): Promise<number> {
    return await this.dataSource.transaction(async (manager) => {
      // SKIP LOCKED: pesanan yang sedang diproses proses lain (mis. webhook pembayaran yang baru
      // masuk) dilewati dulu dan diambil pada menit berikutnya. Pembayaran yang sedang masuk
      // tidak pernah "dibalap" oleh penjadwal.
      const rows: { id: string }[] = await manager.query(
        `SELECT id FROM bookings
          WHERE status = 'PENDING_PAYMENT' AND expires_at <= NOW() AND deleted_at IS NULL
          ORDER BY expires_at ASC
          LIMIT $1
          FOR UPDATE SKIP LOCKED`,
        [limit],
      );
      if (rows.length === 0) return 0;

      const ids = rows.map((row) => row.id);
      const bookings = await manager.getRepository(Booking).findBy({ id: In(ids) });
      const trips = await manager
        .getRepository(Trip)
        .findBy({ id: In([...new Set(bookings.map((b) => b.tripId))]) });
      const titleByTrip = new Map(trips.map((trip) => [trip.id, trip.title]));

      await manager.getRepository(Booking).update({ id: In(ids) }, { status: BookingStatus.EXPIRED });
      await manager
        .getRepository(Payment)
        .update({ bookingId: In(ids), status: PaymentStatus.PENDING }, { status: PaymentStatus.EXPIRED });

      for (const booking of bookings) {
        await this.logs.record(manager, {
          bookingId: booking.id,
          fromStatus: BookingStatus.PENDING_PAYMENT,
          toStatus: BookingStatus.EXPIRED,
          note: 'Batas waktu pembayaran terlewati',
        });

        await this.notifications.create(
          {
            userId: booking.userId,
            type: NotificationType.BOOKING_EXPIRED,
            title: 'Pesanan hangus',
            body: `Pesanan Anda untuk "${titleByTrip.get(booking.tripId) ?? 'trip'}" dibatalkan otomatis karena belum dibayar. Kursi dikembalikan.`,
            refType: NotificationRefType.BOOKING,
            refId: booking.id,
          },
          manager,
        );
      }

      return bookings.length;
    });
  }
}
