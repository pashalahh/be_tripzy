import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { TripStatus } from '../trips/enums/trip-status.enum.js';
import { BookingStatus } from '../bookings/enums/booking.enums.js';

const TRIP_REQUEST_STATUSES = ['OPEN', 'AWARDED', 'EXPIRED', 'CANCELLED'] as const;
const TRIP_OFFER_STATUSES = ['SUBMITTED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'] as const;

// Memetakan hasil GROUP BY menjadi object dengan nilai default 0 untuk setiap status yang dikenal
const counts = (rows: { k: string; c: number | string }[] | undefined, keys: readonly string[]) => {
  const result: Record<string, number> = Object.fromEntries(keys.map((key) => [key, 0]));
  for (const row of rows ?? []) {
    if (Object.hasOwn(result, row.k)) result[row.k] = Number(row.c);
  }
  return result;
};

// Ringkasan beranda untuk Biro dan Wisatawan. Hanya membaca data (read-only).
@Injectable()
export class UserDashboardService {
  constructor(private readonly dataSource: DataSource) {}

  // Mengambil statistik beranda Biro: status verifikasi, trip reguler, pesanan & omzet, rating, dan request/offer
  async biro(userId: string) {
    const bureau = await this.dataSource.getRepository(Bureau).findOneBy({ userId });
    if (!bureau) return { verificationStatus: null };

    const id = bureau.id;
    const q = async <T>(sql: string, params: unknown[] = [id]): Promise<T[]> => (await this.dataSource.query(sql, params)) as T[];

    const [trips, bookingsWithMoney, ratings, openRequests, offers] = await Promise.all([
      // Hanya menghitung open trip reguler (is_custom = false); pendapatan tetap mencakup custom trip
      q<{ k: string; c: number }>(
        `SELECT status AS k, COUNT(*)::int AS c FROM trips
          WHERE bureau_id = $1 AND deleted_at IS NULL AND is_custom = false
          GROUP BY status`,
      ),
      // Gabungkan hitungan status booking + total omzet & peserta PAID dalam 1 kali query
      q<{ k: string; c: number; revenue: string; participants: number }>(
        `SELECT b.status AS k, COUNT(*)::int AS c,
                COALESCE(SUM(b.total_amount), 0) AS revenue,
                COALESCE(SUM(b.participant_count), 0)::int AS participants
           FROM bookings b
           JOIN trips t ON t.id = b.trip_id
          WHERE t.bureau_id = $1 AND b.deleted_at IS NULL
          GROUP BY b.status`,
      ),
      q<{ average: string | null; total: number; unreplied: number }>(
        `SELECT ROUND(AVG(r.score), 2) AS average, COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE r.reply IS NULL)::int AS unreplied
           FROM ratings r
           JOIN bookings b ON b.id = r.booking_id
           JOIN trips t ON t.id = b.trip_id
          WHERE t.bureau_id = $1 AND b.deleted_at IS NULL AND r.is_hidden = false AND r.deleted_at IS NULL`,
      ),
      q<{ c: number }>(
        `SELECT COUNT(*)::int AS c FROM trip_requests r
          WHERE r.status = 'OPEN' AND r.expires_at > NOW() AND r.deleted_at IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM trip_offers o
               WHERE o.request_id = r.id AND o.bureau_id = $1 AND o.deleted_at IS NULL
            )`,
      ),
      q<{ k: string; c: number }>(
        `SELECT status AS k, COUNT(*)::int AS c FROM trip_offers WHERE bureau_id = $1 AND deleted_at IS NULL GROUP BY status`,
      ),
    ]);

    const paidRow = bookingsWithMoney.find((row) => row.k === BookingStatus.PAID);

    return {
      verificationStatus: bureau.verificationStatus,
      trips: counts(trips, Object.values(TripStatus)),
      bookings: counts(bookingsWithMoney, Object.values(BookingStatus)),
      revenue: {
        paidBookingsAmount: Number(paidRow?.revenue ?? 0),
        paidParticipants: Number(paidRow?.participants ?? 0),
      },
      ratings: {
        average: ratings[0]?.average ? Number(ratings[0].average) : 0,
        total: Number(ratings[0]?.total ?? 0),
        awaitingReply: Number(ratings[0]?.unreplied ?? 0),
      },
      tripRequests: { openWithoutMyOffer: Number(openRequests[0]?.c ?? 0) },
      offers: counts(offers, TRIP_OFFER_STATUSES),
    };
  }

  // Mengambil statistik beranda Wisatawan: status booking, tagihan rating, request/offer aktif, dan badge unread
  async wisatawan(userId: string) {
    const q = async <T>(sql: string, params: unknown[] = [userId]): Promise<T[]> => (await this.dataSource.query(sql, params)) as T[];

    const [bookings, toRate, requests, offers, unread] = await Promise.all([
      q<{ waiting: number; active: number; done: number }>(
        `SELECT COUNT(*) FILTER (WHERE b.status = 'PENDING_PAYMENT' AND b.expires_at > NOW())::int AS waiting,
                COUNT(*) FILTER (WHERE b.status = 'PAID' AND t.status IN ('PUBLISHED', 'CLOSED') AND t.deleted_at IS NULL)::int AS active,
                COUNT(*) FILTER (WHERE b.status = 'PAID' AND t.status = 'COMPLETED')::int AS done
           FROM bookings b
           JOIN trips t ON t.id = b.trip_id
          WHERE b.user_id = $1 AND b.deleted_at IS NULL`,
        [userId],
      ),
      // Trip lunas yang sudah COMPLETED dan belum memiliki rating aktif (tidak termasuk rating soft-deleted)
      q<{ c: number }>(
        `SELECT COUNT(*)::int AS c
           FROM bookings b
           JOIN trips t ON t.id = b.trip_id
          WHERE b.user_id = $1 AND b.status = 'PAID' AND t.status = 'COMPLETED' AND b.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM ratings r WHERE r.booking_id = b.id AND r.deleted_at IS NULL)`,
      ),
      q<{ k: string; c: number }>(
        `SELECT status AS k, COUNT(*)::int AS c FROM trip_requests WHERE user_id = $1 AND deleted_at IS NULL GROUP BY status`,
      ),
      // Hanya hitung penawaran SUBMITTED pada request yang masih OPEN, belum kedaluwarsa, dan belum dihapus
      q<{ c: number }>(
        `SELECT COUNT(*)::int AS c
           FROM trip_offers o
           JOIN trip_requests r ON r.id = o.request_id
          WHERE r.user_id = $1
            AND r.status = 'OPEN'
            AND r.expires_at > NOW()
            AND r.deleted_at IS NULL
            AND o.status = 'SUBMITTED'
            AND o.deleted_at IS NULL`,
      ),
      q<{ notifications: number; chats: number }>(
        `SELECT (SELECT COUNT(*)::int FROM notifications WHERE user_id = $1 AND is_read = false) AS notifications,
                (SELECT COUNT(*)::int FROM conversation_messages m JOIN conversations c ON c.id = m.conversation_id
                  WHERE c.tourist_id = $1 AND m.sender_id <> $1
                    AND m.created_at > COALESCE(c.tourist_last_read_at, 'epoch'::timestamptz)) AS chats`,
      ),
    ]);

    return {
      bookings: {
        waitingPayment: Number(bookings[0]?.waiting ?? 0),
        active: Number(bookings[0]?.active ?? 0),
        done: Number(bookings[0]?.done ?? 0),
      },
      awaitingYourRating: Number(toRate[0]?.c ?? 0),
      tripRequests: counts(requests, TRIP_REQUEST_STATUSES),
      offersWaitingYourChoice: Number(offers[0]?.c ?? 0),
      unread: {
        notifications: Number(unread[0]?.notifications ?? 0),
        chatMessages: Number(unread[0]?.chats ?? 0),
      },
    };
  }
}