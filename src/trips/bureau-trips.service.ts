import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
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
import { TripImageType } from './enums/trip-image-type.enum.js';
import { PickupPointType } from './enums/pickup-point-type.enum.js';
import type { TripUploadFiles } from './interfaces/trip-upload-files.interface.js';
import { TripImageStorageService } from './trip-image-storage.service.js';
import { TripSeatsService } from './trip-seats.service.js';
import { TripViewService } from './trip-view.service.js';
import { BureauTripImagesService } from './bureau-trip-images.service.js';
import {
  assertBookingSafeUpdate,
  assertHasChanges,
  assertNoNullRequired,
  assertStatusIn,
  assertTripPublishable,
  fieldError,
  loadTripReferences,
  type TripRuleInput,
  validateTripRules,
} from './bureau-trip.validator.js';
import { cancelBookingsOfCancelledTrip } from '../bookings/trip-cancellation.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { BureausService } from '../bureaus/bureaus.service.js';
import { VehicleType } from '../vehicle-types/entities/vehicle-type.entity.js';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';
import { escapeLike } from '../common/utils/like.util.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';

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
    private readonly tripImages: BureauTripImagesService, // <-- BARU: di-inject di sini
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

  // ===================== BUAT TRIP =====================
  async create(userId: string, dto: CreateTripDto, files: TripUploadFiles = {}) {
    const bureau = await this.requireBureau(userId);
    const status = dto.status ?? TripStatus.DRAFT;

    // Langkah 1: periksa & kompresi foto SEBELUM transaksi DB dibuka
    const planned = await this.storage.compressAll(
      this.storage.plan(this.tripImages.prepareCreateFiles(files)),
    );

    // Langkah 2: satu transaksi untuk trip + kategori + titik jemput + benefit + foto
    let tripId: string;
    try {
      tripId = await this.dataSource.transaction(async (manager) => {
        const { vehicle } = await loadTripReferences(manager, {
          destinationId: dto.destinationId,
          vehicleTypeId: dto.vehicleTypeId,
          vehicleChanged: true,
          categoryIds: dto.categoryIds,
        });
        validateTripRules(dto, vehicle.seatCount, { checkDepartureFuture: true });

        if (status === TripStatus.PUBLISHED) {
          assertTripPublishable({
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
        await this.tripImages.insertImages(manager, trip.id, planned, {
          nextOrder: this.tripImages.emptyOrderMap(),
          hasPrimary: false,
        });

        await this.storage.writeAll(planned);
        return trip.id;
      });
    } catch (error) {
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
    assertHasChanges(dto);
    assertNoNullRequired(dto);

    try {
      await this.dataSource.transaction(async (manager) => {
        const trip = await this.lockOwnTrip(manager, bureau.id, tripId);
        assertStatusIn(trip, EDITABLE_STATUSES, 'diubah');

        const merged: TripRuleInput = {
          departureDate: dto.departureDate ?? trip.departureDate,
          returnDate: dto.returnDate ?? trip.returnDate,
          registrationOpenDate: dto.registrationOpenDate ?? trip.registrationOpenDate,
          registrationCloseDate: dto.registrationCloseDate ?? trip.registrationCloseDate,
          capacity: dto.capacity ?? trip.capacity,
        };
        const vehicleTypeId = dto.vehicleTypeId ?? trip.vehicleTypeId;

        const { vehicle } = await loadTripReferences(manager, {
          destinationId: dto.destinationId,
          vehicleTypeId,
          vehicleChanged: dto.vehicleTypeId !== undefined,
          categoryIds: dto.categoryIds,
        });

        const departureChanged =
          dto.departureDate !== undefined && dto.departureDate !== trip.departureDate;
        validateTripRules(merged, vehicle.seatCount, { checkDepartureFuture: departureChanged });

        // Cek kapasitas + kunci destinasi & jadwal jika sudah ada pesanan aktif
        const reserved = await this.seatsService.countReserved(trip.id, manager);
        assertBookingSafeUpdate(trip, dto, reserved);

        if (dto.pickupPoints && trip.status !== TripStatus.DRAFT) {
          const hasPickup = dto.pickupPoints.some((p) => p.type === PickupPointType.PICKUP);
          if (!hasPickup) {
            throw fieldError(
              'pickupPoints',
              'Trip yang sudah terbit wajib punya minimal 1 titik jemput (PICKUP)',
            );
          }
        }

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
        assertStatusIn(trip, [TripStatus.DRAFT], 'diterbitkan (hanya DRAFT yang bisa diterbitkan)');

        const vehicle = await manager
          .getRepository(VehicleType)
          .findOne({ where: { id: trip.vehicleTypeId }, withDeleted: true });
        if (!vehicle) {
          throw fieldError('vehicleTypeId', 'Tipe kendaraan tidak ditemukan');
        }
        validateTripRules(trip, vehicle.seatCount, { checkDepartureFuture: false });

        const images = await manager.getRepository(TripImage).findBy({ tripId: trip.id });
        const pickupCount = await manager
          .getRepository(TripPickupPoint)
          .countBy({ tripId: trip.id, type: PickupPointType.PICKUP });

        assertTripPublishable({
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
        assertStatusIn(trip, [TripStatus.PUBLISHED], 'ditutup pendaftarannya (hanya trip PUBLISHED)');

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
        assertStatusIn(trip, EDITABLE_STATUSES, 'dibatalkan');

        trip.status = TripStatus.CANCELLED;
        await manager.getRepository(Trip).save(trip);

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

  // ===================== FOTO (didelegasikan ke BureauTripImagesService) =====================
  addImages(
    userId: string,
    tripId: string,
    dto: UploadTripImagesDto,
    files: UploadedDocument[] = [],
  ) {
    return this.tripImages.addImages(userId, tripId, dto, files);
  }

  updateImage(userId: string, tripId: string, imageId: string, dto: UpdateTripImageDto) {
    return this.tripImages.updateImage(userId, tripId, imageId, dto);
  }

  removeImage(userId: string, tripId: string, imageId: string) {
    return this.tripImages.removeImage(userId, tripId, imageId);
  }

  // ===================== bantu: akses & kunci =====================
  private async requireBureau(userId: string): Promise<Bureau> {
    const bureau = await this.bureausService.findByUserId(userId);
    if (!bureau) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Profil Biro tidak ditemukan');
    }
    return bureau;
  }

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

  // ===================== bantu: menulis data anak =====================
  private applyScalarChanges(trip: Trip, dto: UpdateTripDto) {
    const source = dto as Record<string, unknown>;
    const target = trip as unknown as Record<string, unknown>;

    for (const field of SCALAR_FIELDS) {
      if (source[field] === undefined) continue;
      const value = source[field];
      target[field] = typeof value === 'string' ? value.trim() || null : value;
    }
    if (!trip.title) {
      throw fieldError('title', 'Judul trip harus diisi');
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
          throw fieldError('pickupPoints', `Titik jemput ${item.id} bukan milik trip ini`);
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