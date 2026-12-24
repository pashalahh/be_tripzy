import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { Rating } from './entities/rating.entity.js';
import { CreateRatingDto } from './dto/create-rating.dto.js';
import { AdminRatingQueryDto } from './dto/admin-rating-query.dto.js';
import { Booking } from '../bookings/entities/booking.entity.js';
import { BookingStatus } from '../bookings/enums/booking.enums.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { PUBLIC_DETAIL_STATUSES, TripStatus } from '../trips/enums/trip-status.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';
import { containsProfanity } from '../common/utils/profanity.util.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';
import { AbilityService } from '../rbac/ability.service.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationRefType, NotificationType } from '../notifications/enums/notification-type.enum.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';

export interface RatingSummary {
  average: number;
  count: number;
}

// "Rani Putri" -> "Rani P." (nama lengkap pengulas tidak ditampilkan ke publik)
export function publicName(fullName: string): string {
  const [first, ...rest] = fullName.trim().split(/\s+/);
  return rest.length > 0 ? `${first} ${rest[rest.length - 1][0].toUpperCase()}.` : first;
}

@Injectable()
export class RatingsService {
  constructor(
    @InjectRepository(Rating) private readonly ratingRepository: Repository<Rating>,
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
    private readonly abilities: AbilityService,
  ) {}

  // ===================== WISATAWAN: memberi rating =====================
  // Syarat: pesanan milik sendiri, berstatus PAID, dan trip sudah COMPLETED. Satu rating per pesanan:
  // dijaga aplikasi (pesan jelas) DAN database (UNIQUE booking_id, untuk dua permintaan serentak).
  async create(userId: string, bookingId: string, dto: CreateRatingDto) {
    const booking = await this.dataSource.getRepository(Booking).findOne({ where: { id: bookingId, userId } });
    // Pesanan orang lain dibuat tampak "tidak ada" (404), bukan 403
    if (!booking) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Pesanan tidak ditemukan');

    if (booking.status !== BookingStatus.PAID) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.BOOKING_STATUS_INVALID, 'Hanya pesanan yang sudah dibayar yang bisa dinilai');
    }
    const trip = await this.dataSource.getRepository(Trip).findOneBy({ id: booking.tripId });
    if (!trip || trip.status !== TripStatus.COMPLETED) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.TRIP_NOT_COMPLETED, 'Rating baru bisa diberikan setelah trip selesai');
    }
    if (await this.ratingRepository.exists({ where: { bookingId } })) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.ALREADY_RATED, 'Pesanan ini sudah Anda nilai');
    }

    try {
      const rating = await this.ratingRepository.save(
        this.ratingRepository.create({
          bookingId,
          score: dto.score,
          comment: dto.comment || null,
          // Komentar kasar otomatis disembunyikan; tetap tersimpan untuk ditinjau Admin
          isHidden: containsProfanity(dto.comment),
        }),
      );
      return { message: 'Terima kasih atas penilaian Anda', rating: this.toOwnView(rating) };
    } catch (error) {
      rethrowDbError(error); // 23505 -> 409 jika dua permintaan serentak lolos pemeriksaan di atas
    }
  }

  async findMine(userId: string, bookingId: string) {
    const rating = await this.ratingRepository
      .createQueryBuilder('r')
      .innerJoin('r.booking', 'b')
      .where('r.bookingId = :bookingId AND b.userId = :userId', { bookingId, userId })
      .getOne();
    if (!rating) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Anda belum menilai pesanan ini');
    return this.toOwnView(rating);
  }

  // ===================== PUBLIK: ulasan sebuah trip =====================
  async listForTrip(tripId: string, query: PaginationQueryDto, requester?: JwtPayload) {
    const trip = await this.dataSource.getRepository(Trip).findOne({
      where: { id: tripId },
      relations: { bureau: { user: true } },
    });
    const isAdmin = requester?.role === UserRole.ADMIN;
    const isOwnerBureau = requester?.role === UserRole.BIRO && trip?.bureau?.userId === requester.sub;
    const isCustomOwner = !!trip?.isCustom && trip.ownerUserId === requester?.sub;
    const isPublic =
      !!trip &&
      !trip.isCustom &&
      !trip.isHidden &&
      [...PUBLIC_DETAIL_STATUSES, TripStatus.COMPLETED].includes(trip.status) &&
      trip.bureau?.verificationStatus === VerificationStatus.VERIFIED &&
      trip.bureau?.user?.isActive === true;

    if (!trip || (!isAdmin && !isOwnerBureau && !isCustomOwner && !isPublic)) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Trip tidak ditemukan');
    }

    const { skip, take } = toSkipTake(query);
    const [rows, total] = await this.ratingRepository
      .createQueryBuilder('r')
      .innerJoinAndSelect('r.booking', 'b')
      .innerJoinAndSelect('b.user', 'u')
      .where('b.tripId = :tripId AND r.isHidden = false', { tripId })
      .orderBy('r.createdAt', 'DESC')
      .addOrderBy('r.id', 'ASC')
      .skip(skip)
      .take(take)
      .getManyAndCount();

    const summary = (await this.summaryForTrips([tripId])).get(tripId) ?? { average: 0, count: 0 };
    return {
      summary,
      ...paginate(
        rows.map((r) => ({
          id: r.id,
          score: r.score,
          comment: r.comment,
          reviewer: publicName(r.booking.user.name),
          reply: this.toReply(r),
          createdAt: r.createdAt,
        })),
        total,
        query.page,
        query.limit,
      ),
    };
  }

  // Rata-rata dan jumlah ulasan yang TAMPIL, untuk banyak trip sekaligus (satu query).
  // Dipakai rekomendasi dan kartu trip.
  async summaryForTrips(tripIds: string[]): Promise<Map<string, RatingSummary>> {
    const result = new Map<string, RatingSummary>();
    if (tripIds.length === 0) return result;

    const rows: { trip_id: string; average: string; count: number }[] = await this.dataSource.query(
      `SELECT b.trip_id, ROUND(AVG(r.score)::numeric, 2) AS average, COUNT(*)::int AS count
         FROM ratings r
         JOIN bookings b ON b.id = r.booking_id
         JOIN users u ON u.id = b.user_id
        WHERE r.is_hidden = false AND r.deleted_at IS NULL
          AND b.deleted_at IS NULL AND u.deleted_at IS NULL
          AND b.trip_id = ANY($1::uuid[])
        GROUP BY b.trip_id`,
      [tripIds],
    );
    for (const row of rows) result.set(row.trip_id, { average: Number(row.average), count: row.count });
    return result;
  }

  // ===================== BIRO: ulasan untuk trip-trip miliknya =====================
  async listForBureau(bureauId: string, query: PaginationQueryDto) {
    const { skip, take } = toSkipTake(query);
    const [rows, total] = await this.ratingRepository
      .createQueryBuilder('r')
      .innerJoinAndSelect('r.booking', 'b')
      .innerJoinAndSelect('b.user', 'u')
      .innerJoinAndSelect('b.trip', 't')
      .where('t.bureauId = :bureauId AND r.isHidden = false', { bureauId })
      .orderBy('r.createdAt', 'DESC')
      .addOrderBy('r.id', 'ASC')
      .skip(skip)
      .take(take)
      .getManyAndCount();

    const [stat]: { average: string | null; count: number }[] = await this.dataSource.query(
      `SELECT ROUND(AVG(r.score)::numeric, 2) AS average, COUNT(*)::int AS count
         FROM ratings r
         JOIN bookings b ON b.id = r.booking_id
         JOIN users u ON u.id = b.user_id
         JOIN trips t ON t.id = b.trip_id
        WHERE t.bureau_id = $1 AND r.is_hidden = false AND r.deleted_at IS NULL
          AND b.deleted_at IS NULL AND u.deleted_at IS NULL AND t.deleted_at IS NULL`,
      [bureauId],
    );

    return {
      summary: { average: stat?.average ? Number(stat.average) : 0, count: stat?.count ?? 0 },
      ...paginate(
        rows.map((r) => ({
          id: r.id,
          score: r.score,
          comment: r.comment,
          reviewer: publicName(r.booking.user.name),
          trip: { id: r.booking.trip.id, title: r.booking.trip.title },
          reply: this.toReply(r),
          createdAt: r.createdAt,
        })),
        total,
        query.page,
        query.limit,
      ),
    };
  }

  // Balasan Biro atas sebuah ulasan. Hanya Biro pemilik trip. Membuat atau mengubah (satu balasan per ulasan).
  async reply(user: JwtPayload, ratingId: string, text: string) {
    if (containsProfanity(text)) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'Balasan mengandung kata yang tidak pantas');
    }

    return await this.dataSource.transaction(async (manager) => {
      const rating = await this.findReplyableRating(manager, user, ratingId);
      if (rating.isHidden) {
        throw new AppException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, 'Ulasan yang disembunyikan tidak bisa dibalas');
      }

      const firstReply = rating.repliedAt === null;
      rating.reply = text;
      rating.repliedAt = new Date();
      await manager.getRepository(Rating).save(rating);

      // Pengulas diberi tahu hanya pada balasan PERTAMA (mengubah isi balasan tidak mengirim notifikasi lagi)
      if (firstReply) {
        await this.notifications.create(
          {
            userId: rating.booking.userId,
            type: NotificationType.RATING_REPLY,
            title: 'Biro membalas ulasan Anda',
            body: text.slice(0, 100),
            refType: NotificationRefType.BOOKING,
            refId: rating.bookingId,
          },
          manager,
        );
      }
      return { message: 'Balasan tersimpan', id: rating.id, reply: this.toReply(rating) };
    });
  }

  async removeReply(user: JwtPayload, ratingId: string) {
    return await this.dataSource.transaction(async (manager) => {
      const rating = await this.findReplyableRating(manager, user, ratingId);
      rating.reply = null;
      rating.repliedAt = null;
      await manager.getRepository(Rating).save(rating);
      return { message: 'Balasan dihapus', id: rating.id };
    });
  }

  // Boleh membalas atau tidak ditentukan IZIN DARI DATABASE (rating.reply) + syarat kepemilikan-nya
  // (trip.bureauId harus sama dengan Biro si pembalas), dievaluasi CASL. Ulasan milik Biro lain dibuat
  // tampak "tidak ada" (404). Admin dapat mengubah aturannya lewat API role/permission tanpa mengubah kode.
  private async findReplyableRating(manager: EntityManager, user: JwtPayload, ratingId: string): Promise<Rating> {
    const rating = await manager
      .getRepository(Rating)
      .createQueryBuilder('r')
      .innerJoinAndSelect('r.booking', 'b')
      .innerJoinAndSelect('b.trip', 't')
      .where('r.id = :ratingId', { ratingId })
      .setLock('pessimistic_write', undefined, ['r'])
      .getOne();

    const allowed = !!rating && (await this.abilities.can(user, 'reply', 'Rating', { trip: { bureauId: rating.booking.trip.bureauId } }));
    if (!rating || !allowed) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Ulasan tidak ditemukan');
    return rating;
  }

  private toReply(r: Rating) {
    return r.reply ? { text: r.reply, repliedAt: r.repliedAt } : null;
  }

  // ===================== ADMIN: moderasi =====================
  async adminList(query: AdminRatingQueryDto) {
    const qb = this.ratingRepository
      .createQueryBuilder('r')
      .withDeleted()
      .innerJoinAndSelect('r.booking', 'b')
      .innerJoinAndSelect('b.user', 'u')
      .innerJoinAndSelect('b.trip', 't')
      .where('r.deletedAt IS NULL')
      .orderBy('r.createdAt', 'DESC')
      .addOrderBy('r.id', 'ASC');

    if (query.isHidden !== undefined) qb.andWhere('r.isHidden = :isHidden', { isHidden: query.isHidden });
    if (query.maxScore !== undefined) qb.andWhere('r.score <= :maxScore', { maxScore: query.maxScore });

    const { skip, take } = toSkipTake(query);
    const [rows, total] = await qb.skip(skip).take(take).getManyAndCount();

    return paginate(
      rows.map((r) => ({
        id: r.id,
        score: r.score,
        comment: r.comment,
        isHidden: r.isHidden,
        reviewer: { id: r.booking.user.id, name: r.booking.user.name },
        trip: { id: r.booking.trip.id, title: r.booking.trip.title },
        createdAt: r.createdAt,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async setHidden(id: string, hidden: boolean) {
    const rating = await this.ratingRepository.findOneBy({ id });
    if (!rating) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Ulasan tidak ditemukan');

    rating.isHidden = hidden;
    await this.ratingRepository.save(rating);
    return { message: hidden ? 'Ulasan disembunyikan' : 'Ulasan ditampilkan kembali', id, isHidden: hidden };
  }

  private toOwnView(rating: Rating) {
    return {
      id: rating.id,
      bookingId: rating.bookingId,
      score: rating.score,
      comment: rating.comment,
      isHidden: rating.isHidden,
      reply: this.toReply(rating),
      createdAt: rating.createdAt,
    };
  }
}