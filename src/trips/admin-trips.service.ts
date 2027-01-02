import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { Trip } from './entities/trip.entity.js';
import { AdminTripQueryDto } from './dto/admin-trip-query.dto.js';
import { HideTripDto } from './dto/hide-trip.dto.js';
import { TripViewService } from './trip-view.service.js';
import { tripPublicDetailKey } from './trips.service.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  NotificationRefType,
  NotificationType,
} from '../notifications/enums/notification-type.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';
import { escapeLike } from '../common/utils/like.util.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';
import { safeCacheDel } from '../common/utils/cache.util.js';

// Moderasi trip oleh ADMIN: lihat semua trip dan sembunyikan yang bermasalah (PRD FR-D04).
@Injectable()
export class AdminTripsService {
  constructor(
    @InjectRepository(Trip)
    private readonly tripRepository: Repository<Trip>,
    private readonly dataSource: DataSource,
    private readonly viewService: TripViewService,
    private readonly notificationsService: NotificationsService,
    @Optional() @Inject(CACHE_MANAGER) private readonly cacheManager?: Cache,
  ) {}

  // Semua trip dari semua Biro, termasuk DRAFT, CANCELLED, dan yang sudah disembunyikan
  async findAll(query: AdminTripQueryDto) {
    const { skip, take } = toSkipTake(query);

    const qb = this.tripRepository
      .createQueryBuilder('trip')
      .withDeleted()
      .innerJoinAndSelect('trip.bureau', 'bureau')
      .innerJoinAndSelect('trip.destination', 'destination')
      .where('trip.deletedAt IS NULL')
      .orderBy('trip.createdAt', 'DESC')
      .addOrderBy('trip.id', 'ASC')
      .skip(skip)
      .take(take);

    if (query.status) {
      qb.andWhere('trip.status = :status', { status: query.status });
    }
    if (query.isHidden !== undefined) {
      qb.andWhere('trip.isHidden = :isHidden', { isHidden: query.isHidden });
    }
    if (query.bureauId) {
      qb.andWhere('trip.bureauId = :bureauId', { bureauId: query.bureauId });
    }
    if (query.search?.trim()) {
      qb.andWhere(
        '(trip.title ILIKE :search OR destination.name ILIKE :search OR bureau.companyName ILIKE :search)',
        { search: `%${escapeLike(query.search.trim())}%` },
      );
    }

    const [trips, total] = await qb.getManyAndCount();
    const items = await this.viewService.toCards(trips, { moderation: true });
    return paginate(items, total, query.page, query.limit);
  }

  // Detail satu trip untuk Admin (termasuk info moderasi)
  async findOne(id: string) {
    const trip = await this.tripRepository
      .createQueryBuilder('trip')
      .withDeleted()
      .innerJoinAndSelect('trip.bureau', 'bureau')
      .innerJoinAndSelect('trip.destination', 'destination')
      .innerJoinAndSelect('trip.vehicleType', 'vehicleType')
      .where('trip.id = :id', { id })
      .andWhere('trip.deletedAt IS NULL')
      .getOne();

    if (!trip) this.throwNotFound();
    return await this.viewService.toDetail(trip, { moderation: true });
  }

  // Menyembunyikan trip lalu menghapus cache detail publik di Redis agar langsung hilang dari wisatawan
  async hide(id: string, adminId: string, dto: HideTripDto) {
    try {
      await this.dataSource.transaction(async (manager) => {
        const trip = await manager
          .getRepository(Trip)
          .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!trip) this.throwNotFound();

        if (trip.isHidden) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.CONFLICT,
            'Trip ini sudah disembunyikan',
          );
        }

        trip.isHidden = true;
        trip.hiddenReason = dto.reason.trim();
        trip.hiddenBy = adminId;
        trip.hiddenAt = new Date();
        await manager.getRepository(Trip).save(trip);

        await this.notifyBureau(manager, trip, {
          type: NotificationType.TRIP_HIDDEN,
          title: 'Trip Anda disembunyikan Admin',
          body: `Trip "${trip.title}" tidak lagi tampil ke Wisatawan. Alasan: ${trip.hiddenReason}`,
        });
      });
    } catch (error) {
      return rethrowDbError(error);
    }

    await safeCacheDel(this.cacheManager, tripPublicDetailKey(id));
    return { message: 'Trip disembunyikan', trip: await this.findOne(id) };
  }

  // Memulihkan trip yang disembunyikan lalu menghapus cache detail publik di Redis
  async unhide(id: string) {
    try {
      await this.dataSource.transaction(async (manager) => {
        const trip = await manager
          .getRepository(Trip)
          .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!trip) this.throwNotFound();

        if (!trip.isHidden) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.CONFLICT,
            'Trip ini tidak sedang disembunyikan',
          );
        }

        trip.isHidden = false;
        trip.hiddenReason = null;
        trip.hiddenBy = null;
        trip.hiddenAt = null;
        await manager.getRepository(Trip).save(trip);

        await this.notifyBureau(manager, trip, {
          type: NotificationType.TRIP_UNHIDDEN,
          title: 'Trip Anda ditampilkan kembali',
          body: `Trip "${trip.title}" kembali tampil sesuai statusnya.`,
        });
      });
    } catch (error) {
      return rethrowDbError(error);
    }

    await safeCacheDel(this.cacheManager, tripPublicDetailKey(id));
    return { message: 'Trip ditampilkan kembali', trip: await this.findOne(id) };
  }

  private async notifyBureau(
    manager: EntityManager,
    trip: Trip,
    content: { type: NotificationType; title: string; body: string },
  ) {
    const bureau = await manager
      .getRepository(Bureau)
      .findOne({ where: { id: trip.bureauId }, withDeleted: true });
    if (!bureau) return;

    await this.notificationsService.create(
      {
        userId: bureau.userId,
        ...content,
        refType: NotificationRefType.TRIP,
        refId: trip.id,
      },
      manager,
    );
  }

  private throwNotFound(): never {
    throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Trip tidak ditemukan');
  }
}
