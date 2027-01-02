import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type SelectQueryBuilder } from 'typeorm';
import { Trip } from './entities/trip.entity.js';
import { TripImage } from './entities/trip-image.entity.js';
import { TripQueryDto } from './dto/trip-query.dto.js';
import { PUBLIC_DETAIL_STATUSES, TripStatus } from './enums/trip-status.enum.js';
import { TripSort } from './enums/trip-sort.enum.js';
import { TripImageStorageService } from './trip-image-storage.service.js';
import { TripViewService } from './trip-view.service.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { escapeLike } from '../common/utils/like.util.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';
import { todayWib } from '../common/utils/wib-date.util.js';
import { safeCacheGet, safeCacheSet, ttlWithJitter } from '../common/utils/cache.util.js';

export const tripPublicDetailKey = (id: string) => `tripzy:trips:public:detail:${id}`;
const TRIP_LIST_TTL_MS = 30_000; // 30 detik agar sisa kursi (seatsLeft) tetap segar
const TRIP_DETAIL_TTL_MS = 60_000; // 60 detik

// Trip untuk WISATAWAN: lihat daftar (cari, filter, urut) dan buka detail (PRD FR-W02, FR-W05).
@Injectable()
export class TripsService {
  constructor(
    @InjectRepository(Trip)
    private readonly tripRepository: Repository<Trip>,
    @InjectRepository(TripImage)
    private readonly imageRepository: Repository<TripImage>,
    private readonly viewService: TripViewService,
    private readonly storage: TripImageStorageService,
    @Optional() @Inject(CACHE_MANAGER) private readonly cacheManager?: Cache,
  ) {}

  // ===================== DAFTAR (Cache-Aside Redis) =====================
  async findAll(query: TripQueryDto) {
    this.assertRangesValid(query);

    const today = todayWib();
    const listCacheKey = this.buildListCacheKey(query, today);
    const cached = await safeCacheGet<Awaited<ReturnType<typeof paginate>>>(
      this.cacheManager,
      listCacheKey,
    );
    if (cached) return cached;

    const qb = this.createPublicQuery([TripStatus.PUBLISHED]).innerJoinAndSelect(
      'trip.destination',
      'destination',
    );

    if (query.search?.trim()) {
      qb.andWhere(
        `(trip.title ILIKE :search OR destination.name ILIKE :search OR bureau.companyName ILIKE :search)`,
        { search: `%${escapeLike(query.search.trim())}%` },
      );
    }

    if (query.destinationId) {
      qb.andWhere('trip.destinationId = :destinationId', { destinationId: query.destinationId });
    }
    if (query.province?.trim()) {
      qb.andWhere('destination.province ILIKE :province', {
        province: escapeLike(query.province.trim()),
      });
    }
    if (query.categoryId) {
      qb.andWhere(
        `EXISTS (SELECT 1 FROM trip_categories tc
                 WHERE tc.trip_id = trip.id AND tc.category_id = :categoryId)`,
        { categoryId: query.categoryId },
      );
    }
    if (query.minPrice !== undefined) {
      qb.andWhere('trip.price >= :minPrice', { minPrice: query.minPrice });
    }
    if (query.maxPrice !== undefined) {
      qb.andWhere('trip.price <= :maxPrice', { maxPrice: query.maxPrice });
    }
    if (query.dateFrom) {
      qb.andWhere('trip.departureDate >= :dateFrom', { dateFrom: query.dateFrom });
    }
    if (query.dateTo) {
      qb.andWhere('trip.departureDate <= :dateTo', { dateTo: query.dateTo });
    }
    if (query.dateFrom || query.dateTo) {
      qb.andWhere('trip.returnDate >= trip.departureDate');
    }

    qb.andWhere('trip.registrationCloseDate >= :today', { today });
    this.applySort(qb, query.sort);

    const { skip, take } = toSkipTake(query);
    const [trips, total] = await qb.skip(skip).take(take).getManyAndCount();

    const result = paginate(await this.viewService.toCards(trips), total, query.page, query.limit);
    await safeCacheSet(this.cacheManager, listCacheKey, result, ttlWithJitter(TRIP_LIST_TTL_MS, 5_000));
    return result;
  }

  // ===================== DETAIL (Cache-Aside khusus Trip Publik) =====================
  // Trip Custom bersifat privat: TIDAK PERNAH disimpan ke cache publik agar tidak bocor antar-user
  async findOne(id: string, requester?: JwtPayload) {
    const cacheKey = tripPublicDetailKey(id);
    const cached = await safeCacheGet<Awaited<ReturnType<TripViewService['toDetail']>>>(
      this.cacheManager,
      cacheKey,
    );
    if (cached) return cached;

    const trip = await this.createPublicQuery(
      PUBLIC_DETAIL_STATUSES,
      requester?.role === UserRole.WISATAWAN ? requester.sub : undefined,
    )
      .innerJoinAndSelect('trip.destination', 'destination')
      .innerJoinAndSelect('trip.vehicleType', 'vehicleType')
      .andWhere('trip.id = :id', { id })
      .getOne();

    if (!trip) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Trip tidak ditemukan');
    }

    const detail = await this.viewService.toDetail(trip);
    if (!trip.isCustom) {
      await safeCacheSet(this.cacheManager, cacheKey, detail, ttlWithJitter(TRIP_DETAIL_TTL_MS, 10_000));
    }
    return detail;
  }

  // ===================== FILE FOTO =====================
  async getImageFile(tripId: string, imageId: string, requester: JwtPayload) {
    const image = await this.imageRepository.findOne({
      where: { id: imageId, tripId },
      relations: { trip: { bureau: { user: true } } },
    });
    const trip = image?.trip;

    if (!image || !trip || !this.canSeeTripImages(trip, requester)) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Foto tidak ditemukan');
    }

    return await this.storage.resolveFile(image.imagePath);
  }

  // Membuat kunci cache unik berdasarkan kombinasi filter, sort, paginasi, dan tanggal hari ini
  private buildListCacheKey(query: TripQueryDto, today: string): string {
    const normalized = {
      d: today,
      p: query.page,
      l: query.limit,
      s: query.sort,
      q: query.search?.trim().toLowerCase() || '',
      dest: query.destinationId || '',
      prov: query.province?.trim().toLowerCase() || '',
      cat: query.categoryId || '',
      min: query.minPrice ?? '',
      max: query.maxPrice ?? '',
      from: query.dateFrom || '',
      to: query.dateTo || '',
    };
    return `tripzy:trips:public:list:${JSON.stringify(normalized)}`;
  }

  // Aturan "trip boleh dilihat publik" - SATU tempat untuk daftar dan detail
  private createPublicQuery(statuses: TripStatus[], ownerUserId?: string): SelectQueryBuilder<Trip> {
    return this.tripRepository
      .createQueryBuilder('trip')
      .innerJoinAndSelect('trip.bureau', 'bureau')
      .innerJoin('bureau.user', 'bureauUser')
      .where('trip.status IN (:...statuses)', { statuses })
      .andWhere('trip.isHidden = false')
      .andWhere(
        ownerUserId ? '(trip.isCustom = false OR trip.ownerUserId = :ownerUserId)' : 'trip.isCustom = false',
        ownerUserId ? { ownerUserId } : {},
      )
      .andWhere('bureau.verificationStatus = :verified', {
        verified: VerificationStatus.VERIFIED,
      })
      .andWhere('bureauUser.isActive = true');
  }

  private applySort(qb: SelectQueryBuilder<Trip>, sort: TripSort) {
    switch (sort) {
      case TripSort.OLDEST:
        qb.orderBy('trip.createdAt', 'ASC');
        break;
      case TripSort.CHEAPEST:
        qb.orderBy('trip.price', 'ASC').addOrderBy('trip.departureDate', 'ASC');
        break;
      case TripSort.NEWEST:
      default:
        qb.orderBy('trip.createdAt', 'DESC');
        break;
    }
    qb.addOrderBy('trip.id', 'ASC');
  }

  private assertRangesValid(query: TripQueryDto) {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Harga minimum tidak boleh lebih besar dari harga maksimum',
        [{ field: 'minPrice', message: 'Harga minimum tidak boleh lebih besar dari harga maksimum' }],
      );
    }
    if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'dateFrom tidak boleh setelah dateTo',
        [{ field: 'dateFrom', message: 'dateFrom tidak boleh setelah dateTo' }],
      );
    }
  }

  private canSeeTripImages(trip: Trip, requester: JwtPayload): boolean {
    if (requester.role === UserRole.ADMIN) return true;

    const bureau = trip.bureau;
    if (requester.role === UserRole.BIRO && bureau?.userId === requester.sub) return true;

    if (trip.isCustom) return trip.ownerUserId === requester.sub;

    const viewableStatuses = [...PUBLIC_DETAIL_STATUSES, TripStatus.COMPLETED];
    return (
      viewableStatuses.includes(trip.status) &&
      !trip.isHidden &&
      bureau?.verificationStatus === VerificationStatus.VERIFIED &&
      bureau?.user?.isActive === true
    );
  }
}
