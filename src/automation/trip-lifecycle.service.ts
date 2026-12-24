import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationRefType, NotificationType } from '../notifications/enums/notification-type.enum.js';
import { REMINDER_DAYS, ReminderKind } from './enums/reminder-kind.enum.js';
import { returningRows } from '../common/utils/sql.util.js';
import { addDaysWib, todayWib } from '../common/utils/wib-date.util.js';

const REMINDER_FIRST_HOUR_WIB = 6;
const REMINDER_LAST_HOUR_WIB = 21;
const REMINDER_BATCH_LIMIT = 200;

const formatDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const hourWib = (now: Date) =>
  Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Jakarta' }).format(now)) % 24;

@Injectable()
export class TripLifecycleService {
  private readonly logger = new Logger(TripLifecycleService.name);
  private isRunning = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  @Cron('*/30 * * * *')
  async handleCron(): Promise<void> {
    if (String(this.config.get('SCHEDULER_ENABLED') ?? 'true') === 'false') return;
    if (this.isRunning) return;

    this.isRunning = true;
    try {
      for (const [name, step] of [
        ['tutup pendaftaran', () => this.closeDueRegistrations()],
        ['trip selesai', () => this.completeFinishedTrips()],
        ['pengingat', () => this.sendDueReminders()],
      ] as const) {
        try {
          const count = await step();
          if (count > 0) this.logger.log(`${name}: ${count} diproses`);
        } catch (error) {
          this.logger.error(`Penjadwal "${name}" gagal`, error instanceof Error ? error.stack : String(error));
        }
      }
    } finally {
      this.isRunning = false;
    }
  }

  async closeDueRegistrations(limit = 200, today = todayWib()): Promise<number> {
    const rows = returningRows<{ id: string }>(
      await this.dataSource.query(
        `UPDATE trips SET status = 'CLOSED', updated_at = NOW()
          WHERE id IN (
            SELECT id FROM trips
             WHERE status = 'PUBLISHED' AND registration_close_date < $1::date AND deleted_at IS NULL
             ORDER BY registration_close_date ASC
             LIMIT $2
             FOR UPDATE SKIP LOCKED)
        RETURNING id`,
        [today, limit],
      ),
    );
    return rows.length;
  }

  async completeFinishedTrips(limit = 100, today = todayWib()): Promise<number> {
    return await this.dataSource.transaction(async (manager) => {
      const trips = returningRows<{ id: string; title: string }>(
        await manager.query(
          `UPDATE trips SET status = 'COMPLETED', updated_at = NOW()
            WHERE id IN (
              SELECT id FROM trips
               WHERE status IN ('PUBLISHED', 'CLOSED') AND return_date < $1::date AND deleted_at IS NULL
               ORDER BY return_date ASC
               LIMIT $2
               FOR UPDATE SKIP LOCKED)
          RETURNING id, title`,
          [today, limit],
        ),
      );
      if (trips.length === 0) return 0;

      const titles = new Map(trips.map((trip) => [trip.id, trip.title]));
      const bookings: { id: string; user_id: string; trip_id: string }[] = await manager.query(
        `SELECT b.id, b.user_id, b.trip_id
           FROM bookings b
           JOIN users u ON u.id = b.user_id
          WHERE b.trip_id = ANY($1::uuid[])
            AND b.status = 'PAID'
            AND b.deleted_at IS NULL
            AND u.is_active = TRUE
            AND u.deleted_at IS NULL`,
        [trips.map((trip) => trip.id)],
      );

      for (const booking of bookings) {
        await this.notifications.create(
          {
            userId: booking.user_id,
            type: NotificationType.RATE_REMINDER,
            title: 'Bagaimana perjalanan Anda?',
            body: `Trip "${titles.get(booking.trip_id)}" sudah selesai. Beri penilaian untuk membantu wisatawan lain.`,
            refType: NotificationRefType.BOOKING,
            refId: booking.id,
          },
          manager,
        );
      }
      return trips.length;
    });
  }

  async sendDueReminders(now = new Date()): Promise<number> {
    const hour = hourWib(now);
    if (hour < REMINDER_FIRST_HOUR_WIB || hour > REMINDER_LAST_HOUR_WIB) return 0;

    let total = 0;
    for (const kind of Object.values(ReminderKind)) {
      total += await this.sendReminderKind(kind, addDaysWib(REMINDER_DAYS[kind], now));
    }
    return total;
  }

  private async sendReminderKind(kind: ReminderKind, departureDate: string, limit = REMINDER_BATCH_LIMIT): Promise<number> {
    const days = REMINDER_DAYS[kind];

    return await this.dataSource.transaction(async (manager) => {
      const due: {
        booking_id: string;
        user_id: string;
        trip_id: string;
        title: string;
        departure_time: string | null;
        advice: string | null;
      }[] = await manager.query(
        `WITH candidates AS (
           SELECT b.id AS booking_id, b.user_id, t.id AS trip_id, t.title, t.departure_time
             FROM bookings b
             JOIN trips t ON t.id = b.trip_id
             JOIN users u ON u.id = b.user_id
            WHERE b.status = 'PAID' AND b.deleted_at IS NULL
              AND t.status IN ('PUBLISHED', 'CLOSED') AND t.deleted_at IS NULL
              AND u.is_active = TRUE AND u.deleted_at IS NULL
              AND t.departure_date = $1::date
              AND NOT EXISTS (
                SELECT 1 FROM reminder_logs rl
                 WHERE rl.booking_id = b.id AND rl.kind = $2
              )
            ORDER BY b.created_at ASC
            LIMIT $3
         ), inserted AS (
           INSERT INTO reminder_logs (booking_id, kind)
           SELECT booking_id, $2 FROM candidates
           ON CONFLICT (booking_id, kind) DO NOTHING
           RETURNING booking_id
         )
         SELECT c.booking_id, c.user_id, c.trip_id, c.title, c.departure_time,
                (SELECT p.advice FROM trip_weather_predictions p
                  WHERE p.trip_id = c.trip_id AND p.target_date = $1::date) AS advice
           FROM candidates c
           JOIN inserted i ON i.booking_id = c.booking_id`,
        [departureDate, kind, limit],
      );

      for (const row of due) {
        const when = days === 1 ? 'besok' : `${days} hari lagi`;
        const time = row.departure_time ? ` pukul ${row.departure_time.slice(0, 5)}` : '';
        await this.notifications.create(
          {
            userId: row.user_id,
            type: NotificationType.TRIP_REMINDER,
            title: `Berangkat ${when}: ${row.title}`.slice(0, 150),
            body:
              `Perjalanan Anda berangkat ${formatDate(departureDate)}${time}.` +
              (row.advice ? ` Saran: ${row.advice}.` : '') +
              ' Siapkan dokumen dan datang tepat waktu di titik jemput.',
            refType: NotificationRefType.BOOKING,
            refId: row.booking_id,
          },
          manager,
        );
      }
      return due.length;
    });
  }
}