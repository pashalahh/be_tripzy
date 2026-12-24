import { HttpStatus, Injectable } from '@nestjs/common';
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
  ) {}

  // ===================== DAFTAR =====================
  async findAll(query: TripQueryDto) {
    this.assertRangesValid(query);

    const qb = this.createPublicQuery(
      [TripStatus.PUBLISHED], // daftar hanya memuat trip yang masih menerima pendaftar
    ).innerJoinAndSelect('trip.destination', 'destination');

    // ---- cari: judul trip, nama destinasi, atau nama Biro ----
    if (query.search?.trim()) {
      qb.andWhere(
        `(trip.title ILIKE :search OR destination.name ILIKE :search OR bureau.companyName ILIKE :search)`,
        { search: `%${escapeLike(query.search.trim())}%` },
      );
    }

    // ---- filter ----
    if (query.destinationId) {
      qb.andWhere('trip.destinationId = :destinationId', { destinationId: query.destinationId });
    }
    if (query.province?.trim()) {
      qb.andWhere('destination.province ILIKE :province', {
        province: escapeLike(query.province.trim()),
      });
    }
    if (query.categoryId) {
      // EXISTS (bukan JOIN) agar trip tidak muncul dobel dan tidak merusak hitungan halaman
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
      qb.andWhere('trip.returnDate >= trip.departureDate'); // validasi logika tanggal
    }

    // ---- hanya tampilkan trip yang masih menerima pendaftar ----
    qb.andWhere('trip.registrationCloseDate >= :today', { today: todayWib() }) 
    // ---- urut (id ikut diurutkan agar halaman tidak "melompat" saat nilai urut sama) ----
    this.applySort(qb, query.sort);

    const { skip, take } = toSkipTake(query);
    const [trips, total] = await qb.skip(skip).take(take).getManyAndCount();

    return paginate(await this.viewService.toCards(trips), total, query.page, query.limit);
  }

  // ===================== DETAIL =====================
  // requester (Wisatawan) opsional: pemilik Trip Custom boleh melihat Trip Custom miliknya sendiri
  async findOne(id: string, requester?: JwtPayload) {
    const trip = await this.createPublicQuery(PUBLIC_DETAIL_STATUSES, requester?.role === UserRole.WISATAWAN ? requester.sub : undefined)
      .innerJoinAndSelect('trip.destination', 'destination')
      .innerJoinAndSelect('trip.vehicleType', 'vehicleType')
      .andWhere('trip.id = :id', { id })
      .getOne();

    // Trip yang disembunyikan / belum terbit / milik Biro tak terverifikasi dibuat tampak "tidak ada"
    if (!trip) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Trip tidak ditemukan');
    }

    return await this.viewService.toDetail(trip);
  }

  // ===================== FILE FOTO =====================
  // Dibuka semua role yang sudah login, TETAPI hanya foto dari trip yang memang boleh dilihat:
  //   - Admin: semua
  //   - Biro: semua foto tripnya sendiri (termasuk DRAFT), selain itu aturan publik
  //   - Wisatawan: hanya trip publik (PUBLISHED/CLOSED, tidak disembunyikan, Biro terverifikasi dan aktif)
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

  // ===================== bantu =====================
  // Aturan "trip boleh dilihat publik" - SATU tempat untuk daftar dan detail.
  // (BR-12: Biro nonaktif / dihapus => tripnya tak tampil. BR-07: hanya Biro VERIFIED.)
  // ownerUserId (opsional): selain trip publik, sertakan Trip Custom milik user itu
  private createPublicQuery(statuses: TripStatus[], ownerUserId?: string): SelectQueryBuilder<Trip> {
    const qb = this.tripRepository
      .createQueryBuilder('trip')
      .innerJoinAndSelect('trip.bureau', 'bureau')
      .innerJoin('bureau.user', 'bureauUser')
      .where('trip.status IN (:...statuses)', { statuses })
      .andWhere('trip.isHidden = false')
      // Trip Custom bersifat privat: hanya terlihat oleh pemiliknya
      .andWhere(
        ownerUserId ? '(trip.isCustom = false OR trip.ownerUserId = :ownerUserId)' : 'trip.isCustom = false',
        ownerUserId ? { ownerUserId } : {},
      )
      .andWhere('bureau.verificationStatus = :verified', {
        verified: VerificationStatus.VERIFIED,
      })
      .andWhere('bureauUser.isActive = true');
    return qb;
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
