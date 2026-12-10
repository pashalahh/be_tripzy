import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Trip } from './entities/trip.entity.js';
import { TripCategory } from './entities/trip-category.entity.js';
import { TripImage } from './entities/trip-image.entity.js';
import { TripPickupPoint } from './entities/trip-pickup-point.entity.js';
import { PackageBenefit } from './entities/package-benefit.entity.js';
import { CreateTripDto } from './dto/create-trip.dto.js';
import { UpdateTripDto } from './dto/update-trip.dto.js';
import { BureauTripQueryDto } from './dto/bureau-trip-query.dto.js';
import { TripPickupPointInputDto } from './dto/trip-pickup-point-input.dto.js';
import { UploadTripImagesDto } from './dto/upload-trip-images.dto.js';
import { UpdateTripImageDto } from './dto/update-trip-image.dto.js';
import { EDITABLE_STATUSES, TripStatus } from './enums/trip-status.enum.js';
import { MAX_IMAGES_PER_TYPE, TripImageType } from './enums/trip-image-type.enum.js';
import { PickupPointType } from './enums/pickup-point-type.enum.js';
import type { TripUploadFiles } from './interfaces/trip-upload-files.interface.js';
import {
  PlannedTripImage,
  PreparedTripImage,
  TripImageStorageService,
} from './trip-image-storage.service.js';
import { TripSeatsService } from './trip-seats.service.js';
import { cancelBookingsOfCancelledTrip } from '../bookings/trip-cancellation.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { TripViewService } from './trip-view.service.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { BureausService } from '../bureaus/bureaus.service.js';
import { Category } from '../categories/entities/category.entity.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { VehicleType } from '../vehicle_types/entities/vehicle-type.entity.js';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { AppException, type FieldError } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';
import { escapeLike } from '../common/utils/like.util.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';
import { todayWib, tomorrowWib } from '../common/utils/wib-date.util.js';

// Kolom trip biasa (bukan relasi) yang boleh diubah lewat PATCH
const SCALAR_FIELDS = [
  'destinationId',
  'vehicleTypeId',
  'title',
  'description',
  'price',
  'capacity',
  'departureDate',
  'returnDate',
  'departureTime',
  'registrationOpenDate',
  'registrationCloseDate',
  'accommodationName',
  'accommodationDetail',
] as const;

// Kolom WAJIB: boleh tidak dikirim, tetapi tidak boleh dikirim sebagai null/kosong
const REQUIRED_FIELDS = [
  'destinationId',
  'vehicleTypeId',
  'categoryIds',
  'title',
  'price',
  'capacity',
  'departureDate',
  'returnDate',
  'registrationOpenDate',
  'registrationCloseDate',
] as const;

interface TripRuleInput {
  departureDate: string;
  returnDate: string;
  registrationOpenDate: string;
  registrationCloseDate: string;
  capacity: number;
}

// Semua yang dilakukan BIRO pada trip miliknya (PRD FR-B03 s.d. FR-B07).
//
// PRINSIP ROLLBACK (inti modul ini):
//  1. Semua perubahan database yang saling terkait dibungkus dalam SATU transaksi:
//     semuanya berhasil (COMMIT), atau semuanya dibatalkan (ROLLBACK) bila ada satu saja yang gagal.
//  2. FILE di disk tidak ikut di-rollback oleh database, jadi ditangani manual:
//     - file BARU ditulis sebagai langkah TERAKHIR sebelum commit; bila transaksi gagal, file dihapus lagi.
//     - file LAMA baru dihapus SETELAH commit berhasil; bila transaksi gagal, file lama masih utuh.
//  3. Baris trip dikunci (SELECT ... FOR UPDATE) selama transaksi, sehingga dua permintaan yang
//     bersamaan (mis. Biro mengubah kapasitas saat Wisatawan memesan) diproses bergantian, bukan bertabrakan.
@Injectable()
export class BureauTripsService {
  constructor(
    @InjectRepository(Trip)
    private readonly tripRepository: Repository<Trip>,
    private readonly dataSource: DataSource,
    private readonly bureausService: BureausService,
    private readonly viewService: TripViewService,
    private readonly storage: TripImageStorageService,
    private readonly seatsService: TripSeatsService,
    private readonly notifications: NotificationsService,
  ) {}

  // ===================== DAFTAR & DETAIL (trip milik sendiri) =====================
  async findMine(userId: string, query: BureauTripQueryDto) {
    const bureau = await this.requireBureau(userId);
    const { skip, take } = toSkipTake(query);

    const qb = this.tripRepository
      .createQueryBuilder('trip')
      .innerJoinAndSelect('trip.bureau', 'bureau')
      .innerJoinAndSelect('trip.destination', 'destination')
      .where('trip.bureauId = :bureauId', { bureauId: bureau.id })
      .orderBy('trip.createdAt', 'DESC')
      .addOrderBy('trip.id', 'ASC')
      .skip(skip)
      .take(take);

    if (query.status) {
      qb.andWhere('trip.status = :status', { status: query.status });
    }
    if (query.search?.trim()) {
      qb.andWhere('(trip.title ILIKE :search OR destination.name ILIKE :search)', {
        search: `%${escapeLike(query.search.trim())}%`,
      });
    }

    const [trips, total] = await qb.getManyAndCount();
    const items = await this.viewService.toCards(trips, { moderation: true });
    return paginate(items, total, query.page, query.limit);
  }

  async findMineOne(userId: string, tripId: string) {
    const bureau = await this.requireBureau(userId);

    // Trip Biro lain dibuat tampak "tidak ada" (404), bukan 403 (BR-14)
    const trip = await this.tripRepository
      .createQueryBuilder('trip')
      .innerJoinAndSelect('trip.bureau', 'bureau')
      .innerJoinAndSelect('trip.destination', 'destination')
      .innerJoinAndSelect('trip.vehicleType', 'vehicleType')
      .where('trip.id = :tripId', { tripId })
      .andWhere('trip.bureauId = :bureauId', { bureauId: bureau.id })
      .getOne();

    if (!trip) this.throwTripNotFound();

    return await this.viewService.toDetail(trip, { moderation: true });
  }

  // ===================== BUAT TRIP (DRAFT atau langsung terbit) =====================
  async create(userId: string, dto: CreateTripDto, files: TripUploadFiles = {}) {
    const bureau = await this.requireBureau(userId);
    const status = dto.status ?? TripStatus.DRAFT;

    // Langkah 1: periksa foto (di memori saja, disk belum disentuh) dan tentukan nama filenya
    const planned = this.storage.plan(this.prepareCreateFiles(files));

    // Langkah 2: satu transaksi untuk trip + kategori + titik jemput + benefit + foto
    let tripId: string;
    try {
      tripId = await this.dataSource.transaction(async (manager) => {
        const { vehicle } = await this.loadReferences(manager, {
          destinationId: dto.destinationId,
          vehicleTypeId: dto.vehicleTypeId,
          vehicleChanged: true,
          categoryIds: dto.categoryIds,
        });
        this.validateRules(dto, vehicle.seatCount, { checkDepartureFuture: true });

        if (status === TripStatus.PUBLISHED) {
          this.assertPublishable({
            departureDate: dto.departureDate,
            registrationCloseDate: dto.registrationCloseDate,
            pickupCount: (dto.pickupPoints ?? []).filter((p) => p.type === PickupPointType.PICKUP)
              .length,
            galleryCount: planned.filter((p) => p.imageType === TripImageType.GALLERY).length,
            rundownCount: planned.filter((p) => p.imageType === TripImageType.RUNDOWN).length,
          });
        }

        const tripRepo = manager.getRepository(Trip);
        const trip = await tripRepo.save(
          tripRepo.create({
            bureauId: bureau.id,
            destinationId: dto.destinationId,
            vehicleTypeId: dto.vehicleTypeId,
            title: dto.title.trim(),
            description: dto.description?.trim() || null,
            price: dto.price,
            capacity: dto.capacity,
            departureDate: dto.departureDate,
            returnDate: dto.returnDate,
            departureTime: dto.departureTime ?? null,
            registrationOpenDate: dto.registrationOpenDate,
            registrationCloseDate: dto.registrationCloseDate,
            accommodationName: dto.accommodationName?.trim() || null,
            accommodationDetail: dto.accommodationDetail?.trim() || null,
            status,
          }),
        );

        await this.insertCategories(manager, trip.id, dto.categoryIds);
        await this.insertPickupPoints(manager, trip.id, dto.pickupPoints ?? []);
        await this.insertBenefits(manager, trip.id, dto.benefits ?? []);
        await this.insertImages(manager, trip.id, planned, {
          nextOrder: this.emptyOrderMap(),
          hasPrimary: false,
        });

        // Langkah TERAKHIR sebelum commit: tulis file. Gagal menulis => lempar error => ROLLBACK.
        await this.storage.writeAll(planned);
        return trip.id;
      });
    } catch (error) {
      // Transaksi dibatalkan (atau commit gagal): hapus file yang mungkin sudah tertulis
      await this.storage.removeQuietly(planned.map((image) => image.imagePath));
      return rethrowDbError(error);
    }

    return {
      message:
        status === TripStatus.PUBLISHED
          ? 'Trip berhasil diterbitkan'
          : 'Trip berhasil disimpan sebagai draft',
      trip: await this.findMineOne(userId, tripId),
    };
  }

  // ===================== UBAH TRIP =====================
  async update(userId: string, tripId: string, dto: UpdateTripDto) {
    const bureau = await this.requireBureau(userId);
    this.assertHasChanges(dto);
    this.assertNoNullRequired(dto);

    try {
      await this.dataSource.transaction(async (manager) => {
        // Kunci baris trip: tidak ada proses lain yang bisa mengubahnya sampai transaksi ini selesai
        const trip = await this.lockOwnTrip(manager, bureau.id, tripId);
        this.assertStatusIn(trip, EDITABLE_STATUSES, 'diubah');

        const merged: TripRuleInput = {
          departureDate: dto.departureDate ?? trip.departureDate,
          returnDate: dto.returnDate ?? trip.returnDate,
          registrationOpenDate: dto.registrationOpenDate ?? trip.registrationOpenDate,
          registrationCloseDate: dto.registrationCloseDate ?? trip.registrationCloseDate,
          capacity: dto.capacity ?? trip.capacity,
        };
        const vehicleTypeId = dto.vehicleTypeId ?? trip.vehicleTypeId;

        const { vehicle } = await this.loadReferences(manager, {
          destinationId: dto.destinationId,
          vehicleTypeId,
          vehicleChanged: dto.vehicleTypeId !== undefined,
          categoryIds: dto.categoryIds,
        });

        const departureChanged =
          dto.departureDate !== undefined && dto.departureDate !== trip.departureDate;
        this.validateRules(merged, vehicle.seatCount, { checkDepartureFuture: departureChanged });

        // BR-03: kapasitas tidak boleh di bawah kursi yang sudah dipesan
        if (dto.capacity !== undefined) {
          const reserved = await this.seatsService.countReserved(trip.id, manager);
          if (dto.capacity < reserved) {
            throw new AppException(
              HttpStatus.CONFLICT,
              ErrorCode.CAPACITY_BELOW_BOOKED,
              `Kapasitas tidak boleh di bawah jumlah kursi yang sudah dipesan (${reserved})`,
            );
          }
        }

        // Kalau trip sudah terbit, titik jemput PICKUP tidak boleh dikosongkan
        if (dto.pickupPoints && trip.status !== TripStatus.DRAFT) {
          const hasPickup = dto.pickupPoints.some((p) => p.type === PickupPointType.PICKUP);
          if (!hasPickup) {
            throw this.fieldError(
              'pickupPoints',
              'Trip yang sudah terbit wajib punya minimal 1 titik jemput (PICKUP)',
            );
          }
        }

        // ---- terapkan perubahan (harga baru hanya berlaku untuk booking baru: booking
        //      menyimpan total_amount sendiri, jadi booking lama tidak berubah) ----
        this.applyScalarChanges(trip, dto);
        await manager.getRepository(Trip).save(trip);

        if (dto.categoryIds) {
          await manager.getRepository(TripCategory).delete({ tripId: trip.id });
          await this.insertCategories(manager, trip.id, dto.categoryIds);
        }
        if (dto.pickupPoints) {
          await this.syncPickupPoints(manager, trip.id, dto.pickupPoints);
        }
        if (dto.benefits) {
          await manager.getRepository(PackageBenefit).delete({ tripId: trip.id });
          await this.insertBenefits(manager, trip.id, dto.benefits);
        }
        await this.touch(manager, trip.id);
      });
    } catch (error) {
      return rethrowDbError(error);
    }

    return {
      message: 'Trip berhasil diperbarui',
      trip: await this.findMineOne(userId, tripId),
    };
  }

  // ===================== TERBITKAN (DRAFT -> PUBLISHED) =====================
  async publish(userId: string, tripId: string) {
    const bureau = await this.requireBureau(userId);

    try {
      await this.dataSource.transaction(async (manager) => {
        const trip = await this.lockOwnTrip(manager, bureau.id, tripId);
        this.assertStatusIn(trip, [TripStatus.DRAFT], 'diterbitkan (hanya DRAFT yang bisa diterbitkan)');

        // Periksa ulang SEMUA aturan: data draft bisa sudah lama dan master data bisa berubah
        // withDeleted: kendaraan yang sudah dipilih tetap dibaca walau master datanya di-soft-delete
        const vehicle = await manager
          .getRepository(VehicleType)
          .findOne({ where: { id: trip.vehicleTypeId }, withDeleted: true });
        if (!vehicle) {
          throw this.fieldError('vehicleTypeId', 'Tipe kendaraan tidak ditemukan');
        }
        this.validateRules(trip, vehicle.seatCount, { checkDepartureFuture: false });

        const images = await manager.getRepository(TripImage).findBy({ tripId: trip.id });
        const pickupCount = await manager
          .getRepository(TripPickupPoint)
          .countBy({ tripId: trip.id, type: PickupPointType.PICKUP });

        this.assertPublishable({
          departureDate: trip.departureDate,
          registrationCloseDate: trip.registrationCloseDate,
          pickupCount,
          galleryCount: images.filter((i) => i.imageType === TripImageType.GALLERY).length,
          rundownCount: images.filter((i) => i.imageType === TripImageType.RUNDOWN).length,
        });

        trip.status = TripStatus.PUBLISHED;
        await manager.getRepository(Trip).save(trip);
      });
    } catch (error) {
      return rethrowDbError(error);
    }

    return { message: 'Trip berhasil diterbitkan', trip: await this.findMineOne(userId, tripId) };
  }

  // ===================== TUTUP PENDAFTARAN (PUBLISHED -> CLOSED) =====================
  async close(userId: string, tripId: string) {
    const bureau = await this.requireBureau(userId);

    try {
      await this.dataSource.transaction(async (manager) => {
        const trip = await this.lockOwnTrip(manager, bureau.id, tripId);
        this.assertStatusIn(trip, [TripStatus.PUBLISHED], 'ditutup pendaftarannya (hanya trip PUBLISHED)');

        trip.status = TripStatus.CLOSED;
        await manager.getRepository(Trip).save(trip);
      });
    } catch (error) {
      return rethrowDbError(error);
    }

    return { message: 'Pendaftaran ditutup', trip: await this.findMineOne(userId, tripId) };
  }

  // ===================== BATALKAN (DRAFT/PUBLISHED/CLOSED -> CANCELLED) =====================
  async cancel(userId: string, tripId: string) {
    const bureau = await this.requireBureau(userId);

    let affected = { cancelled: 0, refundsPending: 0 };
    try {
      await this.dataSource.transaction(async (manager) => {
        const trip = await this.lockOwnTrip(manager, bureau.id, tripId);
        this.assertStatusIn(trip, EDITABLE_STATUSES, 'dibatalkan');

        trip.status = TripStatus.CANCELLED;
        await manager.getRepository(Trip).save(trip);

        // BR-06: seluruh pesanan trip ini ikut dibatalkan di transaksi yang SAMA. Karena satu transaksi,
        // trip tidak akan pernah berstatus CANCELLED sementara refund-nya gagal dibuat (atau sebaliknya).
        affected = await cancelBookingsOfCancelledTrip(manager, trip, this.notifications);
      });
    } catch (error) {
      return rethrowDbError(error);
    }

    return {
      message:
        affected.cancelled > 0
          ? `Trip dibatalkan. ${affected.cancelled} pesanan ikut dibatalkan, ${affected.refundsPending} di antaranya perlu refund 100%.`
          : 'Trip dibatalkan',
      trip: await this.findMineOne(userId, tripId),
    };
  }

  // ===================== FOTO: TAMBAH =====================
  async addImages(
    userId: string,
    tripId: string,
    dto: UploadTripImagesDto,
    files: UploadedDocument[] = [],
  ) {
    if (files.length === 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.FILE_REQUIRED,
        'Minimal satu foto wajib diunggah (field "files")',
      );
    }
    const bureau = await this.requireBureau(userId);
    const planned = this.storage.plan(this.storage.prepare(dto.imageType, files));

    try {
      await this.dataSource.transaction(async (manager) => {
        const trip = await this.lockOwnTrip(manager, bureau.id, tripId);
        this.assertStatusIn(trip, EDITABLE_STATUSES, 'ditambah fotonya');

        const existing = await manager.getRepository(TripImage).findBy({ tripId: trip.id });
        const sameType = existing.filter((image) => image.imageType === dto.imageType);
        const max = MAX_IMAGES_PER_TYPE[dto.imageType];
        if (sameType.length + planned.length > max) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.CONFLICT,
            `Foto ${dto.imageType} maksimal ${max} per trip (sekarang ${sameType.length}, akan ditambah ${planned.length})`,
          );
        }

        const nextOrder = this.emptyOrderMap();
        for (const image of existing) {
          nextOrder[image.imageType] = Math.max(nextOrder[image.imageType], image.sortOrder + 1);
        }

        await this.insertImages(manager, trip.id, planned, {
          nextOrder,
          hasPrimary: existing.some((image) => image.isPrimary),
        });
        await this.storage.writeAll(planned);
        await this.touch(manager, trip.id);
      });
    } catch (error) {
      await this.storage.removeQuietly(planned.map((image) => image.imagePath));
      return rethrowDbError(error);
    }

    return {
      message: `${planned.length} foto berhasil diunggah`,
      images: await this.viewService.listImages(tripId),
    };
  }

  // ===================== FOTO: JADIKAN SAMPUL / UBAH URUTAN =====================
  async updateImage(userId: string, tripId: string, imageId: string, dto: UpdateTripImageDto) {
    if (dto.isPrimary === undefined && dto.sortOrder === undefined) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Tidak ada data yang diubah. Kirim isPrimary dan/atau sortOrder.',
      );
    }
    const bureau = await this.requireBureau(userId);

    try {
      await this.dataSource.transaction(async (manager) => {
        const trip = await this.lockOwnTrip(manager, bureau.id, tripId);
        this.assertStatusIn(trip, EDITABLE_STATUSES, 'diubah fotonya');

        const imageRepo = manager.getRepository(TripImage);
        const image = await imageRepo.findOneBy({ id: imageId, tripId: trip.id });
        if (!image) {
          throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Foto tidak ditemukan');
        }

        if (dto.isPrimary === true && !image.isPrimary) {
          if (image.imageType !== TripImageType.GALLERY) {
            throw this.fieldError('isPrimary', 'Hanya foto GALLERY yang bisa dijadikan sampul');
          }
          // Urutan penting: turunkan sampul lama DULU, baru naikkan yang baru
          // (database hanya mengizinkan satu sampul per trip)
          await imageRepo.update({ tripId: trip.id, isPrimary: true }, { isPrimary: false });
          image.isPrimary = true;
        }
        if (dto.isPrimary === false && image.isPrimary) {
          throw this.fieldError(
            'isPrimary',
            'Sampul tidak bisa dimatikan langsung. Pilih foto lain sebagai sampul.',
          );
        }
        if (dto.sortOrder !== undefined) {
          image.sortOrder = dto.sortOrder;
        }
        await imageRepo.save(image);
      });
    } catch (error) {
      return rethrowDbError(error);
    }

    return { message: 'Foto berhasil diperbarui', images: await this.viewService.listImages(tripId) };
  }

  // ===================== FOTO: HAPUS =====================
  async removeImage(userId: string, tripId: string, imageId: string) {
    const bureau = await this.requireBureau(userId);
    let removedPath: string;

    try {
      removedPath = await this.dataSource.transaction(async (manager) => {
        const trip = await this.lockOwnTrip(manager, bureau.id, tripId);
        this.assertStatusIn(trip, EDITABLE_STATUSES, 'dihapus fotonya');

        const imageRepo = manager.getRepository(TripImage);
        const image = await imageRepo.findOneBy({ id: imageId, tripId: trip.id });
        if (!image) {
          throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Foto tidak ditemukan');
        }

        const sameType = await imageRepo.find({
          where: { tripId: trip.id, imageType: image.imageType },
          order: { sortOrder: 'ASC', createdAt: 'ASC' },
        });

        // Trip yang sudah terbit wajib tetap punya minimal 1 foto GALLERY dan 1 RUNDOWN
        const mustKeepOne =
          trip.status !== TripStatus.DRAFT &&
          (image.imageType === TripImageType.GALLERY || image.imageType === TripImageType.RUNDOWN);
        if (mustKeepOne && sameType.length <= 1) {
          throw new AppException(
            HttpStatus.CONFLICT,
            ErrorCode.TRIP_NOT_PUBLISHABLE,
            `Foto ${image.imageType} terakhir tidak bisa dihapus karena trip sudah terbit. Unggah foto pengganti dulu.`,
          );
        }

        // PENTING: simpan dulu id, sampul-status, dan path SEBELUM remove().
        // TypeORM mengosongkan `image.id` (menjadi undefined) setelah remove(). Tanpa catatan ini,
        // pencarian "foto berikutnya" di bawah bisa memilih foto yang BARU SAJA dihapus dan
        // memasukkannya kembali ke database (foto hantu: baris ada, file sudah hilang).
        const removedId = image.id;
        const removedPath = image.imagePath;
        const wasPrimary = image.isPrimary;

        await imageRepo.remove(image);

        // Sampul dihapus => foto GALLERY berikutnya otomatis jadi sampul
        if (wasPrimary) {
          const next = sameType.find((other) => other.id !== removedId);
          if (next) {
            next.isPrimary = true;
            await imageRepo.save(next);
          }
        }
        return removedPath;
      });
    } catch (error) {
      return rethrowDbError(error);
    }

    // File dihapus SETELAH commit. Kalau transaksi gagal, file lama tetap utuh (tidak ada foto "hilang").
    await this.storage.removeQuietly([removedPath]);

    return { message: 'Foto berhasil dihapus', images: await this.viewService.listImages(tripId) };
  }

  // ===================== bantu: akses & kunci =====================
  private async requireBureau(userId: string): Promise<Bureau> {
    const bureau = await this.bureausService.findByUserId(userId);
    if (!bureau) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Profil Biro tidak ditemukan');
    }
    return bureau;
  }

  // Mengambil trip MILIK Biro ini sekaligus MENGUNCI barisnya sampai transaksi selesai.
  private async lockOwnTrip(manager: EntityManager, bureauId: string, tripId: string): Promise<Trip> {
    const trip = await manager.getRepository(Trip).findOne({
      where: { id: tripId, bureauId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!trip) this.throwTripNotFound();
    return trip;
  }

  private throwTripNotFound(): never {
    throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Trip tidak ditemukan');
  }

  private assertStatusIn(trip: Trip, allowed: TripStatus[], action: string) {
    if (!allowed.includes(trip.status)) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.TRIP_STATUS_INVALID,
        `Trip berstatus ${trip.status} tidak dapat ${action}`,
      );
    }
  }

  private fieldError(field: string, message: string): AppException {
    return new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, message, [
      { field, message },
    ]);
  }

  // ===================== bantu: aturan bisnis =====================
  // Aturan lintas-kolom (FR-B04, BR-03). Semua pelanggaran dikumpulkan lalu dikirim sekaligus,
  // sehingga aplikasi bisa menandai semua kolom yang salah dalam satu kali kirim.
  private validateRules(
    input: TripRuleInput,
    vehicleSeatCount: number,
    options: { checkDepartureFuture: boolean },
  ) {
    const errors: FieldError[] = [];

    if (input.returnDate < input.departureDate) {
      errors.push({ field: 'returnDate', message: 'Tanggal pulang tidak boleh sebelum tanggal berangkat' });
    }
    if (input.registrationCloseDate > input.departureDate) {
      errors.push({
        field: 'registrationCloseDate',
        message: 'Tutup pendaftaran tidak boleh setelah tanggal berangkat',
      });
    }
    if (input.registrationOpenDate > input.registrationCloseDate) {
      errors.push({
        field: 'registrationOpenDate',
        message: 'Buka pendaftaran tidak boleh setelah tutup pendaftaran',
      });
    }
    if (input.capacity > vehicleSeatCount) {
      errors.push({
        field: 'capacity',
        message: `Kapasitas (${input.capacity}) melebihi jumlah kursi kendaraan (${vehicleSeatCount})`,
      });
    }
    // Pembanding memakai tanggal Jakarta (BR-13), bukan jam server
    if (options.checkDepartureFuture && input.departureDate < tomorrowWib()) {
      errors.push({
        field: 'departureDate',
        message: 'Tanggal berangkat paling cepat besok',
      });
    }

    if (errors.length > 0) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, errors[0].message, errors);
    }
  }

  // Syarat tambahan agar trip BOLEH TAMPIL ke Wisatawan
  private assertPublishable(input: {
    departureDate: string;
    registrationCloseDate: string;
    pickupCount: number;
    galleryCount: number;
    rundownCount: number;
  }) {
    const errors: FieldError[] = [];

    if (input.departureDate < tomorrowWib()) {
      errors.push({ field: 'departureDate', message: 'Tanggal berangkat paling cepat besok' });
    }
    if (input.registrationCloseDate < todayWib()) {
      errors.push({
        field: 'registrationCloseDate',
        message: 'Tanggal tutup pendaftaran sudah lewat',
      });
    }
    if (input.pickupCount < 1) {
      errors.push({ field: 'pickupPoints', message: 'Tambahkan minimal 1 titik jemput (PICKUP)' });
    }
    if (input.galleryCount < 1) {
      errors.push({ field: 'images.gallery', message: 'Unggah minimal 1 foto poster/destinasi (GALLERY)' });
    }
    if (input.rundownCount < 1) {
      errors.push({ field: 'images.rundown', message: 'Foto Rundown wajib diunggah (RUNDOWN)' });
    }

    if (errors.length > 0) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.TRIP_NOT_PUBLISHABLE,
        `Trip belum bisa diterbitkan: ${errors.map((e) => e.message).join('; ')}`,
        errors,
      );
    }
  }

  private assertHasChanges(dto: UpdateTripDto) {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Tidak ada data yang diubah',
      );
    }
  }

  // Validator "opsional" menerima null; untuk kolom wajib itu harus ditolak di sini
  private assertNoNullRequired(dto: UpdateTripDto) {
    const errors: FieldError[] = REQUIRED_FIELDS.filter(
      (field) => (dto as Record<string, unknown>)[field] === null,
    ).map((field) => ({ field, message: 'Kolom ini wajib dan tidak boleh dikosongkan' }));

    if (errors.length > 0) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, errors[0].message, errors);
    }
  }

  // Memastikan destinasi, kendaraan, dan kategori yang DIPILIH benar-benar ada.
  //  - destinationId undefined  = tidak diubah, tidak diperiksa
  //  - vehicleChanged = false   = kendaraan lama tetap dipakai; walau sudah di-soft-delete tetap dibaca
  //    (kapasitas masih perlu dibandingkan dengan jumlah kursinya), jadi edit trip tidak ikut terblokir
  private async loadReferences(
    manager: EntityManager,
    refs: {
      destinationId?: string;
      vehicleTypeId: string;
      vehicleChanged: boolean;
      categoryIds?: string[];
    },
  ) {
    const errors: FieldError[] = [];

    if (refs.destinationId) {
      const destination = await manager
        .getRepository(Destination)
        .findOneBy({ id: refs.destinationId });
      if (!destination) {
        errors.push({ field: 'destinationId', message: 'Destinasi tidak ditemukan' });
      }
    }

    const vehicle = await manager.getRepository(VehicleType).findOne({
      where: { id: refs.vehicleTypeId },
      withDeleted: !refs.vehicleChanged,
    });
    if (!vehicle) {
      errors.push({ field: 'vehicleTypeId', message: 'Tipe kendaraan tidak ditemukan' });
    }

    if (refs.categoryIds) {
      const found = await manager.getRepository(Category).findBy({ id: In(refs.categoryIds) });
      if (found.length !== new Set(refs.categoryIds).size) {
        errors.push({ field: 'categoryIds', message: 'Ada kategori yang tidak ditemukan' });
      }
    }

    if (errors.length > 0 || !vehicle) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        errors[0]?.message ?? 'Data referensi tidak valid',
        errors,
      );
    }
    return { vehicle };
  }

  // ===================== bantu: menulis data anak =====================
  private applyScalarChanges(trip: Trip, dto: UpdateTripDto) {
    const source = dto as Record<string, unknown>;
    const target = trip as unknown as Record<string, unknown>;

    for (const field of SCALAR_FIELDS) {
      if (source[field] === undefined) continue;
      const value = source[field];
      target[field] = typeof value === 'string' ? value.trim() || null : value;
    }
    // title wajib: bila hasil trim kosong, tolak
    if (!trip.title) {
      throw this.fieldError('title', 'Judul trip harus diisi');
    }
  }

  private async insertCategories(manager: EntityManager, tripId: string, categoryIds: string[]) {
    const repo = manager.getRepository(TripCategory);
    await repo.insert([...new Set(categoryIds)].map((categoryId) => ({ tripId, categoryId })));
  }

  private async insertPickupPoints(
    manager: EntityManager,
    tripId: string,
    items: TripPickupPointInputDto[],
  ) {
    if (items.length === 0) return;
    const repo = manager.getRepository(TripPickupPoint);
    await repo.insert(items.map((item) => ({ tripId, ...this.pickupFields(item) })));
  }

  // Menyamakan titik jemput di database dengan daftar kiriman Biro:
  // yang punya id = diperbarui, tanpa id = ditambah, yang tidak disebut = dihapus.
  // Titik jemput yang sudah dipilih pemesan (nanti, lewat FK dari bookings) tidak bisa dihapus:
  // database menolak, lalu rethrowDbError menerjemahkannya menjadi 409.
  private async syncPickupPoints(
    manager: EntityManager,
    tripId: string,
    items: TripPickupPointInputDto[],
  ) {
    const repo = manager.getRepository(TripPickupPoint);
    const existing = await repo.findBy({ tripId });
    const existingById = new Map(existing.map((point) => [point.id, point]));
    const keep = new Set<string>();

    for (const item of items) {
      if (item.id) {
        const current = existingById.get(item.id);
        if (!current) {
          throw this.fieldError('pickupPoints', `Titik jemput ${item.id} bukan milik trip ini`);
        }
        keep.add(item.id);
        await repo.save(Object.assign(current, this.pickupFields(item)));
      } else {
        await repo.save(repo.create({ tripId, ...this.pickupFields(item) }));
      }
    }

    const removed = existing.filter((point) => !keep.has(point.id));
    if (removed.length > 0) {
      await repo.remove(removed);
    }
  }

  private pickupFields(item: TripPickupPointInputDto) {
    return {
      type: item.type,
      name: item.name.trim(),
      address: item.address?.trim() || null,
      mapUrl: item.mapUrl ?? null,
      pickupTime: item.pickupTime ?? null,
    };
  }

  private async insertBenefits(manager: EntityManager, tripId: string, names: string[]) {
    const cleaned = names.map((name) => name.trim()).filter(Boolean);
    if (cleaned.length === 0) return;
    await manager.getRepository(PackageBenefit).insert(cleaned.map((name) => ({ tripId, name })));
  }

  private emptyOrderMap(): Record<TripImageType, number> {
    return {
      [TripImageType.GALLERY]: 0,
      [TripImageType.RUNDOWN]: 0,
      [TripImageType.VEHICLE]: 0,
      [TripImageType.ACCOMMODATION]: 0,
    };
  }

  // Menulis baris foto. Foto GALLERY pertama otomatis menjadi sampul bila trip belum punya sampul.
  private async insertImages(
    manager: EntityManager,
    tripId: string,
    planned: PlannedTripImage[],
    state: { nextOrder: Record<TripImageType, number>; hasPrimary: boolean },
  ) {
    if (planned.length === 0) return;
    const repo = manager.getRepository(TripImage);
    let hasPrimary = state.hasPrimary;

    const rows = planned.map((image) => {
      const isPrimary = image.imageType === TripImageType.GALLERY && !hasPrimary;
      if (isPrimary) hasPrimary = true;
      return repo.create({
        tripId,
        imageType: image.imageType,
        imagePath: image.imagePath,
        isPrimary,
        sortOrder: state.nextOrder[image.imageType]++,
      });
    });
    await repo.save(rows);
  }

  // Foto dari form "buat trip": 4 field, tiap jenis ada batas jumlahnya
  private prepareCreateFiles(files: TripUploadFiles): PreparedTripImage[] {
    const groups: [TripImageType, UploadedDocument[] | undefined][] = [
      [TripImageType.GALLERY, files.gallery],
      [TripImageType.RUNDOWN, files.rundown],
      [TripImageType.VEHICLE, files.vehicle],
      [TripImageType.ACCOMMODATION, files.accommodation],
    ];

    return groups.flatMap(([type, list]) => {
      const items = list ?? [];
      if (items.length > MAX_IMAGES_PER_TYPE[type]) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_ERROR,
          `Foto ${type} maksimal ${MAX_IMAGES_PER_TYPE[type]} per trip`,
        );
      }
      return this.storage.prepare(type, items);
    });
  }

  // updated_at ikut diperbarui walaupun hanya data anak (foto, titik jemput) yang berubah
  private async touch(manager: EntityManager, tripId: string) {
    await manager
      .getRepository(Trip)
      .createQueryBuilder()
      .update()
      .set({ updatedAt: () => 'NOW()' })
      .where('id = :tripId', { tripId })
      .execute();
  }
}
