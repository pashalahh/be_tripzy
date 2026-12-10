import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserRole } from '../user/enums/user-role.enum.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';
import { TripStatus } from '../trips/enums/trip-status.enum.js';
import { BookingStatus } from '../bookings/enums/booking.enums.js';

// Hitung jumlah per kelompok, lalu isi nol untuk kelompok yang tidak muncul
function countsOf(rows: { k: string; c: number | string }[], keys: string[]): Record<string, number> {
  const result = Object.fromEntries(keys.map((key) => [key, 0]));
  for (const row of rows) result[row.k] = Number(row.c);
  return result;
}

// Ringkasan angka untuk beranda Admin (FR-D01). Hanya membaca, tanpa mengubah data.
@Injectable()
export class AdminDashboardService {
  constructor(private readonly dataSource: DataSource) {}

  async summary() {
    const q = <T>(sql: string): Promise<T[]> => this.dataSource.query(sql);

    const [users, bureaus, trips, bookings, revenue, refunds] = await Promise.all([
      q<{ k: string; c: number }>(`SELECT role AS k, COUNT(*)::int AS c FROM users WHERE deleted_at IS NULL GROUP BY role`),
      q<{ k: string; c: number }>(`SELECT verification_status AS k, COUNT(*)::int AS c FROM bureaus WHERE deleted_at IS NULL GROUP BY verification_status`),
      q<{ k: string; c: number }>(`SELECT status AS k, COUNT(*)::int AS c FROM trips WHERE deleted_at IS NULL GROUP BY status`),
      q<{ k: string; c: number }>(`SELECT status AS k, COUNT(*)::int AS c FROM bookings WHERE deleted_at IS NULL GROUP BY status`),
      q<{ total: string | null; participants: number }>(
        `SELECT COALESCE(SUM(total_amount), 0) AS total, COALESCE(SUM(participant_count), 0)::int AS participants
           FROM bookings WHERE status = 'PAID' AND deleted_at IS NULL`,
      ),
      q<{ pending_count: number; pending_amount: string | null }>(
        `SELECT COUNT(*)::int AS pending_count, COALESCE(SUM(refund_amount), 0) AS pending_amount
           FROM bookings WHERE refund_status = 'PENDING' AND deleted_at IS NULL`,
      ),
    ]);

    const extra = await this.extra();
    return {
      users: countsOf(users, Object.values(UserRole)),
      bureaus: countsOf(bureaus, Object.values(VerificationStatus)),
      trips: countsOf(trips, Object.values(TripStatus)),
      bookings: countsOf(bookings, Object.values(BookingStatus)),
      revenue: {
        // Total pesanan yang SEDANG berstatus lunas (pesanan yang dibatalkan/refund tidak dihitung)
        paidBookingsAmount: Number(revenue[0]?.total ?? 0),
        paidParticipants: Number(revenue[0]?.participants ?? 0),
      },
      refunds: {
        pendingCount: Number(refunds[0]?.pending_count ?? 0),
        pendingAmount: Number(refunds[0]?.pending_amount ?? 0),
      },
      ...extra,
      generatedAt: new Date().toISOString(),
    };
  }

  // Angka fitur lanjutan: rating, refund otomatis, request trip, dan pengiriman email/push.
  // Dipisah dari 6 query utama; kegagalan di sini tidak boleh merusak ringkasan utama.
  private async extra() {
    const q = async <T>(sql: string): Promise<T[]> => ((await this.dataSource.query(sql)) as T[] | undefined) ?? [];
    const first = <T>(rows: T[]): Partial<T> => rows[0] ?? {};

    const [ratings, refundAuto, requests, offers, deliveries] = await Promise.all([
      q<{ total: number; average: string | null; hidden: number; low_visible: number; unreplied: number }>(
        `SELECT COUNT(*)::int AS total, ROUND(AVG(score) FILTER (WHERE is_hidden = false), 2) AS average,
                COUNT(*) FILTER (WHERE is_hidden)::int AS hidden,
                COUNT(*) FILTER (WHERE is_hidden = false AND score <= 2)::int AS low_visible,
                COUNT(*) FILTER (WHERE is_hidden = false AND reply IS NULL)::int AS unreplied
           FROM ratings WHERE deleted_at IS NULL`,
      ),
      q<{ k: string; c: number }>(
        // Refund yang masih PENDING dikelompokkan: sedang dicoba otomatis vs sudah diserahkan ke Admin (percobaan habis)
        `SELECT CASE WHEN refund_status = 'REFUNDED' THEN 'refunded'
                     WHEN refund_attempts >= 3 THEN 'needsManual' ELSE 'autoQueue' END AS k, COUNT(*)::int AS c
           FROM bookings WHERE deleted_at IS NULL AND refund_status IN ('PENDING', 'REFUNDED') GROUP BY 1`,
      ),
      q<{ k: string; c: number }>(`SELECT status AS k, COUNT(*)::int AS c FROM trip_requests WHERE deleted_at IS NULL GROUP BY status`),
      q<{ k: string; c: number }>(`SELECT status AS k, COUNT(*)::int AS c FROM trip_offers WHERE deleted_at IS NULL GROUP BY status`),
      q<{ k: string; c: number }>(`SELECT status AS k, COUNT(*)::int AS c FROM notification_deliveries GROUP BY status`),
    ]);

    const r = first(ratings);
    return {
      ratings: {
        total: Number(r.total ?? 0),
        average: r.average ? Number(r.average) : 0,
        hidden: Number(r.hidden ?? 0),
        lowScoreVisible: Number(r.low_visible ?? 0),
        awaitingReply: Number(r.unreplied ?? 0),
      },
      refundAutomation: countsOf(refundAuto, ['autoQueue', 'needsManual', 'refunded']),
      tripRequests: countsOf(requests, ['OPEN', 'AWARDED', 'EXPIRED', 'CANCELLED']),
      tripOffers: countsOf(offers, ['SUBMITTED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED']),
      notificationDeliveries: countsOf(deliveries, ['PENDING', 'SENT', 'FAILED', 'SKIPPED']),
    };
  }
}
