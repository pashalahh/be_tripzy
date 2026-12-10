import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Bureau } from '../bureaus/entities/bureau.entity.js';

const counts = (rows: { k: string; c: number }[] | undefined, keys: string[]) => {
  const result: Record<string, number> = Object.fromEntries(keys.map((key) => [key, 0]));
  for (const row of rows ?? []) result[row.k] = Number(row.c);
  return result;
};

// Ringkasan beranda untuk Biro dan Wisatawan. Hanya membaca.
@Injectable()
export class UserDashboardService {
  constructor(private readonly dataSource: DataSource) {}

  async biro(userId: string) {
    const bureau = await this.dataSource.getRepository(Bureau).findOneBy({ userId });
    if (!bureau) return { verificationStatus: null };
    const id = bureau.id;
    const q = async <T>(sql: string, params: unknown[] = [id]): Promise<T[]> => (await this.dataSource.query(sql, params)) as T[];

    const [trips, bookings, money, ratings, openRequests, offers] = await Promise.all([
      q<{ k: string; c: number }>(`SELECT status AS k, COUNT(*)::int AS c FROM trips WHERE bureau_id = $1 AND deleted_at IS NULL AND is_custom = false GROUP BY status`),
      q<{ k: string; c: number }>(
        `SELECT b.status AS k, COUNT(*)::int AS c FROM bookings b JOIN trips t ON t.id = b.trip_id
          WHERE t.bureau_id = $1 AND b.deleted_at IS NULL GROUP BY b.status`,
      ),
      q<{ revenue: string; participants: number }>(
        `SELECT COALESCE(SUM(b.total_amount), 0) AS revenue, COALESCE(SUM(b.participant_count), 0)::int AS participants
           FROM bookings b JOIN trips t ON t.id = b.trip_id
          WHERE t.bureau_id = $1 AND b.status = 'PAID' AND b.deleted_at IS NULL`,
      ),
      q<{ average: string | null; total: number; unreplied: number }>(
        `SELECT ROUND(AVG(r.score), 2) AS average, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE r.reply IS NULL)::int AS unreplied
           FROM ratings r JOIN bookings b ON b.id = r.booking_id JOIN trips t ON t.id = b.trip_id
          WHERE t.bureau_id = $1 AND r.is_hidden = false AND r.deleted_at IS NULL`,
      ),
      q<{ c: number }>(
        `SELECT COUNT(*)::int AS c FROM trip_requests r
          WHERE r.status = 'OPEN' AND r.expires_at > NOW() AND r.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM trip_offers o WHERE o.request_id = r.id AND o.bureau_id = $1 AND o.deleted_at IS NULL)`,
      ),
      q<{ k: string; c: number }>(`SELECT status AS k, COUNT(*)::int AS c FROM trip_offers WHERE bureau_id = $1 AND deleted_at IS NULL GROUP BY status`),
    ]);

    return {
      verificationStatus: bureau.verificationStatus,
      trips: counts(trips, ['DRAFT', 'PUBLISHED', 'CLOSED', 'COMPLETED', 'CANCELLED']),
      bookings: counts(bookings, ['PENDING_PAYMENT', 'PAID', 'CANCELLED', 'EXPIRED']),
      revenue: { paidBookingsAmount: Number(money[0]?.revenue ?? 0), paidParticipants: Number(money[0]?.participants ?? 0) },
      ratings: {
        average: ratings[0]?.average ? Number(ratings[0].average) : 0,
        total: Number(ratings[0]?.total ?? 0),
        awaitingReply: Number(ratings[0]?.unreplied ?? 0),
      },
      tripRequests: { openWithoutMyOffer: Number(openRequests[0]?.c ?? 0) },
      offers: counts(offers, ['SUBMITTED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED']),
    };
  }

  async wisatawan(userId: string) {
    const q = async <T>(sql: string, params: unknown[] = [userId]): Promise<T[]> => (await this.dataSource.query(sql, params)) as T[];

    const [bookings, toRate, requests, offers, unread] = await Promise.all([
      q<{ waiting: number; active: number; done: number }>(
        `SELECT COUNT(*) FILTER (WHERE b.status = 'PENDING_PAYMENT' AND b.expires_at > NOW())::int AS waiting,
                COUNT(*) FILTER (WHERE b.status = 'PAID' AND t.status IN ('PUBLISHED', 'CLOSED'))::int AS active,
                COUNT(*) FILTER (WHERE b.status = 'PAID' AND t.status = 'COMPLETED')::int AS done
           FROM bookings b JOIN trips t ON t.id = b.trip_id WHERE b.user_id = $1 AND b.deleted_at IS NULL`,
        [userId],
      ),
      q<{ c: number }>(
        // Trip sudah selesai, sudah dibayar, tetapi belum dinilai
        `SELECT COUNT(*)::int AS c FROM bookings b JOIN trips t ON t.id = b.trip_id
          WHERE b.user_id = $1 AND b.status = 'PAID' AND t.status = 'COMPLETED' AND b.deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM ratings r WHERE r.booking_id = b.id)`,
      ),
      q<{ k: string; c: number }>(`SELECT status AS k, COUNT(*)::int AS c FROM trip_requests WHERE user_id = $1 AND deleted_at IS NULL GROUP BY status`),
      q<{ c: number }>(
        `SELECT COUNT(*)::int AS c FROM trip_offers o JOIN trip_requests r ON r.id = o.request_id
          WHERE r.user_id = $1 AND r.status = 'OPEN' AND o.status = 'SUBMITTED' AND o.deleted_at IS NULL`,
      ),
      q<{ notifications: number; chats: number }>(
        `SELECT (SELECT COUNT(*)::int FROM notifications WHERE user_id = $1 AND is_read = false) AS notifications,
                (SELECT COUNT(*)::int FROM conversation_messages m JOIN conversations c ON c.id = m.conversation_id
                  WHERE c.tourist_id = $1 AND m.sender_id <> $1
                    AND m.created_at > COALESCE(c.tourist_last_read_at, 'epoch'::timestamptz)) AS chats`,
      ),
    ]);

    return {
      bookings: { waitingPayment: bookings[0]?.waiting ?? 0, active: bookings[0]?.active ?? 0, done: bookings[0]?.done ?? 0 },
      awaitingYourRating: Number(toRate[0]?.c ?? 0),
      tripRequests: counts(requests, ['OPEN', 'AWARDED', 'EXPIRED', 'CANCELLED']),
      offersWaitingYourChoice: Number(offers[0]?.c ?? 0),
      unread: { notifications: unread[0]?.notifications ?? 0, chatMessages: unread[0]?.chats ?? 0 },
    };
  }
}
