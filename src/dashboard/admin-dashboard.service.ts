import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { DataSource } from 'typeorm';
import { UserRole } from '../user/enums/user-role.enum.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';
import { TripStatus } from '../trips/enums/trip-status.enum.js';
import { BookingStatus } from '../bookings/enums/booking.enums.js';
import { DeliveryStatus } from '../notifications/enums/delivery.enums.js';
import { safeCacheDel, safeCacheGet, safeCacheSet, ttlWithJitter } from '../common/utils/cache.util.js';

const ADMIN_SUMMARY_CACHE_KEY = 'tripzy:dashboard:admin:summary';
const SUMMARY_CACHE_TTL_MS = 30_000;
const MAX_AUTO_REFUND_ATTEMPTS = 3;
const TRIP_REQUEST_STATUSES = ['OPEN', 'AWARDED', 'EXPIRED', 'CANCELLED'] as const;
const TRIP_OFFER_STATUSES = ['SUBMITTED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'] as const;

// Memetakan hasil GROUP BY menjadi object dengan nilai default 0 untuk setiap key yang diharapkan
function countsOf(rows: { k: string; c: number | string }[] | undefined, keys: readonly string[]): Record<string, number> {
  const result = Object.fromEntries(keys.map((key) => [key, 0]));
  for (const row of rows ?? []) {
    if (Object.hasOwn(result, row.k)) result[row.k] = Number(row.c);
  }
  return result;
}

interface BookingMetricsRow {
  paid_amount: string | null;
  paid_participants: number;
  pending_refund_count: number;
  pending_refund_amount: string | null;
  refund_auto_queue: number;
  refund_needs_manual: number;
  refund_refunded: number;
}

type AdminSummaryData = Awaited<ReturnType<AdminDashboardService['computeSummary']>>;

// Ringkasan angka untuk beranda Admin (FR-D01). Read-only dengan Redis cache 30 detik.
@Injectable()
export class AdminDashboardService {
  private readonly logger = new Logger(AdminDashboardService.name);
  private inFlightSummary: Promise<AdminSummaryData> | null = null;

  constructor(
    private readonly dataSource: DataSource,
    // @Optional() agar unit test lama yang tidak mem-mock CACHE_MANAGER tetap berjalan lancar
    @Optional() @Inject(CACHE_MANAGER) private readonly cacheManager?: Cache,
  ) {}

  // Mengembalikan ringkasan dashboard Admin menggunakan pola Cache-Aside (Redis) + deduplikasi request paralel
  async summary(forceRefresh = false): Promise<AdminSummaryData> {
    if (!forceRefresh) {
      const cached = await safeCacheGet<AdminSummaryData>(this.cacheManager, ADMIN_SUMMARY_CACHE_KEY);
      if (cached) return cached;

      if (this.inFlightSummary) {
        return this.inFlightSummary;
      }
    }

    const promise = this.computeSummary()
      .then(async (data) => {
        await safeCacheSet(
          this.cacheManager,
          ADMIN_SUMMARY_CACHE_KEY,
          data,
          ttlWithJitter(SUMMARY_CACHE_TTL_MS, 5_000),
        );
        return data;
      })
      .finally(() => {
        this.inFlightSummary = null;
      });

    this.inFlightSummary = promise;
    return promise;
  }

  // Menghapus cache ringkasan dashboard di Redis secara manual (Active Invalidation / untuk unit test)
  async clearCache(): Promise<void> {
    await safeCacheDel(this.cacheManager, ADMIN_SUMMARY_CACHE_KEY);
  }

  // Menjalankan query agregasi utama (pengguna, biro, trip, booking, omzet, refund) + metrik tambahan
  private async computeSummary() {
    const q = <T>(sql: string, params?: unknown[]): Promise<T[]> => this.dataSource.query(sql, params);

    const [users, bureaus, trips, bookings, bookingMetrics] = await Promise.all([
      q<{ k: string; c: number }>(`SELECT role AS k, COUNT(*)::int AS c FROM users WHERE deleted_at IS NULL GROUP BY role`),
      q<{ k: string; c: number }>(
        `SELECT verification_status AS k, COUNT(*)::int AS c FROM bureaus WHERE deleted_at IS NULL GROUP BY verification_status`,
      ),
      q<{ k: string; c: number }>(`SELECT status AS k, COUNT(*)::int AS c FROM trips WHERE deleted_at IS NULL GROUP BY status`),
      q<{ k: string; c: number }>(`SELECT status AS k, COUNT(*)::int AS c FROM bookings WHERE deleted_at IS NULL GROUP BY status`),
      q<BookingMetricsRow>(
        `SELECT COALESCE(SUM(total_amount) FILTER (WHERE status = 'PAID'), 0) AS paid_amount,
                COALESCE(SUM(participant_count) FILTER (WHERE status = 'PAID'), 0)::int AS paid_participants,
                COUNT(*) FILTER (WHERE refund_status = 'PENDING')::int AS pending_refund_count,
                COALESCE(SUM(refund_amount) FILTER (WHERE refund_status = 'PENDING'), 0) AS pending_refund_amount,
                COUNT(*) FILTER (WHERE refund_status = 'PENDING' AND refund_attempts < $1)::int AS refund_auto_queue,
                COUNT(*) FILTER (WHERE refund_status = 'PENDING' AND refund_attempts >= $1)::int AS refund_needs_manual,
                COUNT(*) FILTER (WHERE refund_status = 'REFUNDED')::int AS refund_refunded
           FROM bookings
          WHERE deleted_at IS NULL`,
        [MAX_AUTO_REFUND_ATTEMPTS],
      ),
    ]);

    const m = bookingMetrics[0];
    const extra = await this.extra();

    return {
      users: countsOf(users, Object.values(UserRole)),
      bureaus: countsOf(bureaus, Object.values(VerificationStatus)),
      trips: countsOf(trips, Object.values(TripStatus)),
      bookings: countsOf(bookings, Object.values(BookingStatus)),
      revenue: {
        paidBookingsAmount: Number(m?.paid_amount ?? 0),
        paidParticipants: Number(m?.paid_participants ?? 0),
      },
      refunds: {
        pendingCount: Number(m?.pending_refund_count ?? 0),
        pendingAmount: Number(m?.pending_refund_amount ?? 0),
      },
      refundAutomation: {
        autoQueue: Number(m?.refund_auto_queue ?? 0),
        needsManual: Number(m?.refund_needs_manual ?? 0),
        refunded: Number(m?.refund_refunded ?? 0),
      },
      ...extra,
      generatedAt: new Date().toISOString(),
    };
  }

  // Mengambil angka fitur lanjutan (rating, request trip, penawaran, pengiriman notifikasi) secara terisolasi
  private async extra() {
    const safeQuery = async <T>(label: string, sql: string): Promise<T[]> => {
      try {
        return ((await this.dataSource.query(sql)) as T[] | undefined) ?? [];
      } catch (error) {
        this.logger.warn(`Query tambahan dashboard "${label}" gagal: ${(error as Error).message}`);
        return [];
      }
    };

    const [ratings, requests, offers, deliveries] = await Promise.all([
      safeQuery<{ total: number; average: string | null; hidden: number; low_visible: number; unreplied: number }>(
        'ratings',
        `SELECT COUNT(*)::int AS total, ROUND(AVG(score) FILTER (WHERE is_hidden = false), 2) AS average,
                COUNT(*) FILTER (WHERE is_hidden)::int AS hidden,
                COUNT(*) FILTER (WHERE is_hidden = false AND score <= 2)::int AS low_visible,
                COUNT(*) FILTER (WHERE is_hidden = false AND reply IS NULL)::int AS unreplied
           FROM ratings WHERE deleted_at IS NULL`,
      ),
      safeQuery<{ k: string; c: number }>(
        'trip_requests',
        `SELECT status AS k, COUNT(*)::int AS c FROM trip_requests WHERE deleted_at IS NULL GROUP BY status`,
      ),
      safeQuery<{ k: string; c: number }>(
        'trip_offers',
        `SELECT status AS k, COUNT(*)::int AS c FROM trip_offers WHERE deleted_at IS NULL GROUP BY status`,
      ),
      safeQuery<{ k: string; c: number }>(
        'notification_deliveries',
        `SELECT status AS k, COUNT(*)::int AS c FROM notification_deliveries GROUP BY status`,
      ),
    ]);

    const r = ratings[0];
    return {
      ratings: {
        total: Number(r?.total ?? 0),
        average: r?.average ? Number(r.average) : 0,
        hidden: Number(r?.hidden ?? 0),
        lowScoreVisible: Number(r?.low_visible ?? 0),
        awaitingReply: Number(r?.unreplied ?? 0),
      },
      tripRequests: countsOf(requests, TRIP_REQUEST_STATUSES),
      tripOffers: countsOf(offers, TRIP_OFFER_STATUSES),
      notificationDeliveries: countsOf(deliveries, Object.values(DeliveryStatus)),
    };
  }
}