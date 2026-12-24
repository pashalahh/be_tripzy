import { HttpStatus, Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { TripRequest } from './entities/trip-request.entity.js';
import { TripOffer } from './entities/trip-offer.entity.js';
import { TripOfferStatus, TripRequestStatus } from './enums/trip-request.enums.js';
import { CreateOfferDto, CreateTripRequestDto, TripRequestQueryDto, UpdateOfferDto, UpdateTripRequestDto } from './dto/trip-request.dto.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { VehicleType } from '../vehicle-types/entities/vehicle-type.entity.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { TripStatus } from '../trips/enums/trip-status.enum.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { Booking } from '../bookings/entities/booking.entity.js';
import { OfferRundownStorageService } from './offer-rundown-storage.service.js';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationRefType, NotificationType } from '../notifications/enums/notification-type.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';
import { returningRows } from '../common/utils/sql.util.js';
import { paginate } from '../common/utils/paginate.util.js';
import { addDaysWib, shiftDateOnly, startOfDayWib, todayWib } from '../common/utils/wib-date.util.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';

// Aturan bisnis Request Trip (Kamus Data tabel 20-21)
const MIN_DAYS_AHEAD = 4; // tanggal berangkat paling cepat H+4
const CLOSE_DAYS_BEFORE_START = 3; // request kedaluwarsa 3 hari sebelum berangkat
const MAX_OPEN_REQUESTS_PER_USER = 5;
const MAX_OFFER_REVISIONS = 3;
const MAX_BUREAUS_NOTIFIED = 500;

const err = (status: HttpStatus, code: ErrorCode, message: string) => new AppException(status, code, message);
const notFound = (what: string) => err(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, `${what} tidak ditemukan`);

@Injectable()
export class TripRequestsService {
  private readonly logger = new Logger(TripRequestsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
    private readonly bookings: BookingsService,
    private readonly rundownStorage: OfferRundownStorageService,
  ) {}

  // ============================ WISATAWAN: request ============================
  async create(userId: string, dto: CreateTripRequestDto) {
    this.assertStartDate(dto.startDate);
    await this.assertReferences(this.dataSource.manager, dto.destinationId, dto.vehicleTypeId);

    return await this.dataSource.transaction(async (manager) => {
      // Batas request OPEN per pengguna. Pengguna dikunci dulu agar dua permintaan serentak tidak melewati batas.
      await manager.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [userId]);
      const [{ open }]: { open: number }[] = await manager.query(
        `SELECT COUNT(*)::int AS open FROM trip_requests WHERE user_id = $1 AND status = 'OPEN' AND deleted_at IS NULL`,
        [userId],
      );
      if (open >= MAX_OPEN_REQUESTS_PER_USER) {
        throw err(HttpStatus.CONFLICT, ErrorCode.CONFLICT, `Maksimal ${MAX_OPEN_REQUESTS_PER_USER} request yang sedang terbuka. Batalkan salah satu dulu.`);
      }

      const request = await manager.getRepository(TripRequest).save(
        manager.getRepository(TripRequest).create({
          userId,
          destinationId: dto.destinationId,
          vehicleTypeId: dto.vehicleTypeId ?? null,
          peopleCount: dto.peopleCount,
          durationDays: dto.durationDays,
          startDate: dto.startDate,
          places: dto.places ?? null,
          notes: dto.notes ?? null,
          status: TripRequestStatus.OPEN,
          expiresAt: this.expiresAtFor(dto.startDate),
        }),
      );

      // Semua Biro terverifikasi diberi tahu, dalam transaksi yang sama (request gagal dibuat = tidak ada notifikasi)
      const destination = await manager.getRepository(Destination).findOneByOrFail({ id: dto.destinationId });
      const bureaus: { user_id: string }[] = await manager.query(
        `SELECT b.user_id FROM bureaus b JOIN users u ON u.id = b.user_id
          WHERE b.verification_status = 'VERIFIED' AND u.is_active = true AND u.deleted_at IS NULL
          LIMIT $1`,
        [MAX_BUREAUS_NOTIFIED],
      );
      for (const bureau of bureaus) {
        await this.notifications.create(
          {
            userId: bureau.user_id,
            type: NotificationType.REQUEST_NEW,
            title: 'Request trip baru',
            body: `${dto.peopleCount} orang, ${dto.durationDays} hari ke ${destination.name}, berangkat ${dto.startDate}.`,
            refType: NotificationRefType.REQUEST,
            refId: request.id,
          },
          manager,
        );
      }
      return this.toRequestView(request);
    });
  }

  async listMine(userId: string, query: TripRequestQueryDto) {
    const qb = this.dataSource
      .getRepository(TripRequest)
      .createQueryBuilder('r')
      .innerJoinAndSelect('r.destination', 'd')
      .where('r.userId = :userId', { userId })
      .orderBy('r.createdAt', 'DESC')
      .addOrderBy('r.id', 'ASC');
    if (query.status) qb.andWhere('r.status = :status', { status: query.status });

    const [rows, total] = await qb.skip((query.page - 1) * query.limit).take(query.limit).getManyAndCount();
    const counts = await this.offerCounts(rows.map((r) => r.id));
    return paginate(
      rows.map((r) => ({ ...this.toRequestView(r), destination: this.toDestination(r.destination), offerCount: counts.get(r.id) ?? 0 })),
      total,
      query.page,
      query.limit,
    );
  }

  async findMine(userId: string, id: string) {
    const request = await this.ownRequest(this.dataSource.manager, userId, id);
    const counts = await this.offerCounts([id]);
    // Setelah ACC: id Trip Custom hasilnya, supaya aplikasi bisa langsung membukanya
    const custom: { id: string }[] = await this.dataSource.query(
      `SELECT t.id FROM trips t JOIN trip_offers o ON o.id = t.source_offer_id
        WHERE o.request_id = $1 AND t.deleted_at IS NULL LIMIT 1`,
      [id],
    );
    return {
      ...this.toRequestView(request),
      destination: this.toDestination(request.destination),
      offerCount: counts.get(id) ?? 0,
      customTripId: custom[0]?.id ?? null,
    };
  }

  // PATCH: hanya saat OPEN dan BELUM ada penawaran (kalau sudah ada, Biro sudah menghitung harga berdasar isinya)
  async update(userId: string, id: string, dto: UpdateTripRequestDto) {
    const REQUIRED_REQUEST = ['destinationId', 'peopleCount', 'durationDays', 'startDate'] as const;
    if (Object.values(dto).every((v) => v === undefined)) {
      throw err(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'Tidak ada data yang diubah');
    }
    const nullFields = REQUIRED_REQUEST.filter((f) => (dto as Record<string, unknown>)[f] === null);
    if (nullFields.length > 0) {
      throw err(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        `Kolom wajib tidak boleh null: ${nullFields.join(', ')}`,
      );
    }

    if (dto.startDate) this.assertStartDate(dto.startDate);
    if (dto.destinationId || dto.vehicleTypeId) {
      await this.assertReferences(this.dataSource.manager, dto.destinationId, dto.vehicleTypeId);
    }

    try {
      return await this.dataSource.transaction(async (manager) => {
        const request = await this.lockOwnRequest(manager, userId, id);
        this.assertOpen(request);

        const [{ offers }]: { offers: number }[] = await manager.query(
          `SELECT COUNT(*)::int AS offers FROM trip_offers WHERE request_id = $1 AND status = 'SUBMITTED' AND deleted_at IS NULL`,
          [id],
        );
        if (offers > 0) {
          throw err(
            HttpStatus.CONFLICT,
            ErrorCode.REQUEST_HAS_OFFERS,
            'Request sudah memiliki penawaran sehingga tidak bisa diubah. Batalkan lalu buat request baru.',
          );
        }

        Object.assign(request, {
          ...(dto.destinationId !== undefined && { destinationId: dto.destinationId }),
          ...(dto.vehicleTypeId !== undefined && { vehicleTypeId: dto.vehicleTypeId }),
          ...(dto.peopleCount !== undefined && { peopleCount: dto.peopleCount }),
          ...(dto.durationDays !== undefined && { durationDays: dto.durationDays }),
          ...(dto.places !== undefined && { places: dto.places }),
          ...(dto.notes !== undefined && { notes: dto.notes }),
        });
        if (dto.startDate) {
          request.startDate = dto.startDate;
          request.expiresAt = this.expiresAtFor(dto.startDate);
        }
        delete (request as Partial<TripRequest>).destination;
        return this.toRequestView(await manager.getRepository(TripRequest).save(request));
      });
    } catch (error) {
      if (error instanceof AppException) throw error;
      return rethrowDbError(error);
    }
  }

  // OPEN -> CANCELLED. Penawaran yang masih berjalan ditolak dan Biro-nya diberi tahu.
  async cancel(userId: string, id: string) {
    return await this.dataSource.transaction(async (manager) => {
      const request = await this.lockOwnRequest(manager, userId, id);
      this.assertOpen(request);

      request.status = TripRequestStatus.CANCELLED;
      await manager.getRepository(TripRequest).save(request);
      const rejected = await this.rejectSubmittedOffers(manager, id, null, 'Request dibatalkan oleh pemiliknya');
      void rejected;
      return { message: 'Request dibatalkan', id, status: request.status };
    });
  }

  async listOffers(userId: string, id: string) {
    const request = await this.ownRequest(this.dataSource.manager, userId, id);
    const offers = await this.dataSource
      .getRepository(TripOffer)
      .createQueryBuilder('o')
      .withDeleted()
      .innerJoinAndSelect('o.bureau', 'b')
      .innerJoinAndSelect('o.vehicleType', 'v')
      .where('o.requestId = :id AND o.deletedAt IS NULL AND o.status IN (:...statuses)', {
        id,
        statuses: [TripOfferStatus.SUBMITTED, TripOfferStatus.ACCEPTED],
      })
      .orderBy('o.pricePerPerson', 'ASC')
      .addOrderBy('o.id', 'ASC')
      .getMany();

    return {
      items: offers.map((o) => ({
        id: o.id,
        status: o.status,
        bureau: { id: o.bureau.id, companyName: o.bureau.companyName, city: o.bureau.city },
        vehicle: { id: o.vehicleType.id, name: o.vehicleType.name, seatCount: o.vehicleType.seatCount },
        pricePerPerson: o.pricePerPerson,
        totalPrice: Math.round(o.pricePerPerson * request.peopleCount * 100) / 100,
        facilities: o.facilities,
        description: o.description,
        rundownUrl: o.rundownImagePath ? `/offers/${o.id}/rundown` : null,
        revisionCount: o.revisionCount,
        contact: o.status === TripOfferStatus.ACCEPTED ? { name: o.contactName, phone: o.contactPhone } : null,
        createdAt: o.createdAt,
      })),
    };
  }

  // ACC penawaran: SATU transaksi. Penawaran terpilih ACCEPTED, sisanya REJECTED, request AWARDED,
  // dan Trip Custom dibuat. Jika salah satu gagal, semuanya dibatalkan (Atomicity).
  async acceptOffer(userId: string, requestId: string, offerId: string) {
    return await this.dataSource.transaction(async (manager) => {
      const request = await this.lockOwnRequest(manager, userId, requestId);
      this.assertOpen(request);

      const offer = await manager
        .getRepository(TripOffer)
        .findOne({ where: { id: offerId, requestId }, lock: { mode: 'pessimistic_write' } });
      if (!offer) throw notFound('Penawaran');
      if (offer.status !== TripOfferStatus.SUBMITTED) {
        throw err(HttpStatus.CONFLICT, ErrorCode.OFFER_STATUS_INVALID, 'Penawaran ini sudah tidak aktif');
      }

      const [destination, vehicle, bureau] = await Promise.all([
        manager.getRepository(Destination).findOne({ where: { id: request.destinationId }, withDeleted: true }),
        manager.getRepository(VehicleType).findOne({ where: { id: offer.vehicleTypeId }, withDeleted: true }),
        manager.getRepository(Bureau).findOne({ where: { id: offer.bureauId }, relations: { user: true } }),
      ]);
      if (!destination || !vehicle) {
        throw err(HttpStatus.CONFLICT, ErrorCode.CONFLICT, 'Data destinasi atau kendaraan penawaran sudah tidak tersedia');
      }
      if (!bureau || bureau.verificationStatus !== VerificationStatus.VERIFIED || !bureau.user?.isActive) {
        throw err(HttpStatus.CONFLICT, ErrorCode.OFFER_STATUS_INVALID, 'Biro pengirim penawaran sudah tidak aktif atau tidak terverifikasi');
      }

      offer.status = TripOfferStatus.ACCEPTED;
      await manager.getRepository(TripOffer).save(offer);
      request.status = TripRequestStatus.AWARDED;
      delete (request as Partial<TripRequest>).destination;
      await manager.getRepository(TripRequest).save(request);

      const today = todayWib();
      const trip = await manager.getRepository(Trip).save(
        manager.getRepository(Trip).create({
          bureauId: offer.bureauId,
          destinationId: request.destinationId,
          vehicleTypeId: offer.vehicleTypeId,
          title: `Trip Custom: ${destination.name}`,
          description: offer.description,
          price: offer.pricePerPerson,
          capacity: Math.min(request.peopleCount, vehicle.seatCount),
          departureDate: request.startDate,
          returnDate: shiftDateOnly(request.startDate, request.durationDays - 1),
          registrationOpenDate: today,
          registrationCloseDate: request.startDate,
          status: TripStatus.PUBLISHED,
          isCustom: true,
          ownerUserId: request.userId,
          sourceOfferId: offer.id,
        }),
      );

      const passengers = await this.bookings.resolvePassengers(request.userId, { participantCount: request.peopleCount }, manager, true);
      const bookingId = await this.bookings.createWithin(
        manager,
        request.userId,
        { tripId: trip.id, participantCount: request.peopleCount, notes: 'Dibuat otomatis dari Request Trip' },
        passengers,
      );
      const booking = await manager.getRepository(Booking).findOneByOrFail({ id: bookingId });

      await this.rejectSubmittedOffers(manager, requestId, offer.id, 'Wisatawan memilih penawaran lain');
      await this.notifications.create(
        {
          userId: bureau.userId,
          type: NotificationType.OFFER_ACCEPTED,
          title: 'Penawaran Anda diterima',
          body: `Penawaran untuk ${destination.name} disetujui. Hubungi wisatawan untuk menyiapkan perjalanan.`,
          refType: NotificationRefType.OFFER,
          refId: offer.id,
        },
        manager,
      );

      return {
        message: 'Penawaran diterima. Trip Custom dan pesanan Anda sudah dibuat, selesaikan pembayaran sebelum batas waktu.',
        tripId: trip.id,
        offerId: offer.id,
        booking: {
          id: booking.id,
          bookingCode: booking.paidAt ? booking.bookingCode : null,
          participantCount: booking.participantCount,
          totalAmount: booking.totalAmount,
          expiresAt: booking.expiresAt,
        },
        contact: { name: offer.contactName, phone: offer.contactPhone },
      };
    });
  }

  // ============================ BIRO: lihat request & kirim penawaran ============================
  async listOpenForBureau(query: TripRequestQueryDto, bureauUserId: string) {
    const bureau = await this.requireBureau(bureauUserId);
    const [rows, total] = await this.dataSource
      .getRepository(TripRequest)
      .createQueryBuilder('r')
      .innerJoinAndSelect('r.destination', 'd')
      .innerJoinAndSelect('r.user', 'u')
      .where(`r.status = 'OPEN' AND r.expiresAt > NOW()`)
      .orderBy('r.createdAt', 'DESC')
      .addOrderBy('r.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit)
      .getManyAndCount();

    const offered = new Set<string>();
    if (rows.length > 0) {
      const mine: { request_id: string }[] = await this.dataSource.query(
        `SELECT request_id FROM trip_offers WHERE bureau_id = $1 AND request_id = ANY($2::uuid[]) AND deleted_at IS NULL`,
        [bureau.id, rows.map((r) => r.id)],
      );
      for (const m of mine) offered.add(m.request_id);
    }

    return paginate(
      rows.map((r) => ({
        ...this.toRequestView(r),
        destination: this.toDestination(r.destination),
        tourist: { name: r.user.name.split(' ')[0] },
        alreadyOffered: offered.has(r.id),
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async createOffer(bureauUserId: string, requestId: string, dto: CreateOfferDto) {
    const bureau = await this.requireBureau(bureauUserId);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const request = await manager.getRepository(TripRequest).findOne({ where: { id: requestId }, lock: { mode: 'pessimistic_write' } });
        if (!request) throw notFound('Request');
        this.assertOpen(request);

        await this.assertVehicleFits(manager, dto.vehicleTypeId, request.peopleCount);

        const offer = await manager.getRepository(TripOffer).save(
          manager.getRepository(TripOffer).create({ ...dto, requestId, bureauId: bureau.id, status: TripOfferStatus.SUBMITTED }),
        );
        await this.notifications.create(
          {
            userId: request.userId,
            type: NotificationType.OFFER_NEW,
            title: 'Penawaran baru',
            body: `${bureau.companyName} mengajukan penawaran untuk request Anda.`,
            refType: NotificationRefType.OFFER,
            refId: offer.id,
          },
          manager,
        );
        return this.toOfferView(offer);
      });
    } catch (error) {
      if (error instanceof AppException) throw error;
      // UNIQUE (request, bureau): satu Biro hanya satu penawaran per request
      rethrowDbError(error);
    }
  }

  // Revisi penawaran (PATCH): hanya SUBMITTED, request masih OPEN, maksimal 3 kali
  async updateOffer(bureauUserId: string, offerId: string, dto: UpdateOfferDto) {
    const REQUIRED_OFFER = ['vehicleTypeId', 'pricePerPerson', 'facilities', 'description', 'contactName', 'contactPhone'] as const;
    if (Object.values(dto).every((v) => v === undefined)) {
      throw err(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'Tidak ada data yang diubah');
    }
    const nullFields = REQUIRED_OFFER.filter((f) => (dto as Record<string, unknown>)[f] === null);
    if (nullFields.length > 0) {
      throw err(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        `Kolom wajib tidak boleh null: ${nullFields.join(', ')}`,
      );
    }

    const bureau = await this.requireBureau(bureauUserId);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const offer = await this.lockOwnOffer(manager, bureau.id, offerId);
        const request = await manager.getRepository(TripRequest).findOneOrFail({ where: { id: offer.requestId }, lock: { mode: 'pessimistic_write' } });
        this.assertOpen(request);
        if (offer.status !== TripOfferStatus.SUBMITTED) {
          throw err(HttpStatus.CONFLICT, ErrorCode.OFFER_STATUS_INVALID, 'Hanya penawaran yang masih aktif yang bisa direvisi');
        }
        if (offer.revisionCount >= MAX_OFFER_REVISIONS) {
          throw err(HttpStatus.CONFLICT, ErrorCode.OFFER_STATUS_INVALID, `Revisi maksimal ${MAX_OFFER_REVISIONS} kali`);
        }
        if (dto.vehicleTypeId) await this.assertVehicleFits(manager, dto.vehicleTypeId, request.peopleCount);

        Object.assign(offer, dto);
        delete (offer as Partial<TripOffer>).vehicleType;
        delete (offer as Partial<TripOffer>).bureau;
        offer.revisionCount += 1;
        await manager.getRepository(TripOffer).save(offer);

        await this.notifications.create(
          {
            userId: request.userId,
            type: NotificationType.OFFER_NEW,
            title: 'Penawaran diperbarui',
            body: `${bureau.companyName} memperbarui penawarannya.`,
            refType: NotificationRefType.OFFER,
            refId: offer.id,
          },
          manager,
        );
        return this.toOfferView(offer);
      });
    } catch (error) {
      if (error instanceof AppException) throw error;
      return rethrowDbError(error);
    }
  }

  // ============================ RUNDOWN PENAWARAN ============================
  // Unggah/ganti gambar rundown. Hanya Biro pemilik, penawaran masih aktif, request masih terbuka.
  async uploadRundown(bureauUserId: string, offerId: string, file?: UploadedDocument) {
    const bureau = await this.requireBureau(bureauUserId);
    if (!(await this.dataSource.getRepository(TripOffer).existsBy({ id: offerId, bureauId: bureau.id }))) throw notFound('Penawaran');
    const prepared = await this.rundownStorage.compress(this.rundownStorage.prepare(file));

    let newPath: string | null = null;
    let oldPath: string | null = null;
    try {
      await this.dataSource.transaction(async (manager) => {
        const offer = await this.lockOwnOffer(manager, bureau.id, offerId);
        const request = await manager.getRepository(TripRequest).findOneOrFail({ where: { id: offer.requestId } });
        this.assertOpen(request);
        if (offer.status !== TripOfferStatus.SUBMITTED) {
          throw err(HttpStatus.CONFLICT, ErrorCode.OFFER_STATUS_INVALID, 'Rundown hanya bisa diubah pada penawaran yang masih aktif');
        }
        newPath = await this.rundownStorage.save(offer.id, prepared);
        oldPath = offer.rundownImagePath;
        await manager.getRepository(TripOffer).update({ id: offer.id }, { rundownImagePath: newPath });
      });
    } catch (error) {
      await this.rundownStorage.remove(newPath);
      throw error;
    }
    await this.rundownStorage.remove(oldPath);
    return { message: 'Rundown tersimpan', rundownUrl: `/offers/${offerId}/rundown` };
  }

  async deleteRundown(bureauUserId: string, offerId: string) {
    const bureau = await this.requireBureau(bureauUserId);
    const oldPath = await this.dataSource.transaction(async (manager) => {
      const offer = await this.lockOwnOffer(manager, bureau.id, offerId);
      const request = await manager.getRepository(TripRequest).findOneOrFail({ where: { id: offer.requestId } });
      this.assertOpen(request);
      if (offer.status !== TripOfferStatus.SUBMITTED) {
        throw err(HttpStatus.CONFLICT, ErrorCode.OFFER_STATUS_INVALID, 'Rundown hanya bisa diubah pada penawaran yang masih aktif');
      }
      await manager.getRepository(TripOffer).update({ id: offer.id }, { rundownImagePath: null });
      return offer.rundownImagePath;
    });
    await this.rundownStorage.remove(oldPath);
    return { message: 'Rundown dihapus' };
  }

  async getRundownFile(user: JwtPayload, offerId: string) {
    const offer = await this.dataSource
      .getRepository(TripOffer)
      .findOne({ where: { id: offerId }, relations: { request: true, bureau: true } });
    const allowed =
      !!offer &&
      (user.role === UserRole.ADMIN || offer.bureau.userId === user.sub || offer.request.userId === user.sub);
    if (!offer || !allowed || !offer.rundownImagePath) throw notFound('Rundown');

    return await this.rundownStorage.resolveReadableFile(offer.rundownImagePath);
  }

  async withdrawOffer(bureauUserId: string, offerId: string) {
    const bureau = await this.requireBureau(bureauUserId);
    return await this.dataSource.transaction(async (manager) => {
      const offer = await this.lockOwnOffer(manager, bureau.id, offerId);
      if (offer.status !== TripOfferStatus.SUBMITTED) {
        throw err(HttpStatus.CONFLICT, ErrorCode.OFFER_STATUS_INVALID, 'Hanya penawaran yang masih aktif yang bisa ditarik');
      }
      offer.status = TripOfferStatus.WITHDRAWN;
      await manager.getRepository(TripOffer).save(offer);
      return { message: 'Penawaran ditarik', id: offer.id, status: offer.status };
    });
  }

  async listMyOffers(bureauUserId: string, query: TripRequestQueryDto) {
    const bureau = await this.requireBureau(bureauUserId);
    const qb = this.dataSource
      .getRepository(TripOffer)
      .createQueryBuilder('o')
      .innerJoinAndSelect('o.request', 'r')
      .innerJoinAndSelect('r.destination', 'd')
      .where('o.bureauId = :bureauId', { bureauId: bureau.id })
      .orderBy('o.createdAt', 'DESC')
      .addOrderBy('o.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);
    if (query.status) qb.andWhere('r.status = :status', { status: query.status });

    const [rows, total] = await qb.getManyAndCount();
    return paginate(
      rows.map((o) => ({
        ...this.toOfferView(o),
        request: {
          id: o.request.id,
          status: o.request.status,
          destination: o.request.destination.name,
          startDate: o.request.startDate,
        },
      })),
      total,
      query.page,
      query.limit,
    );
  }

  // ============================ OTOMATIS: request kedaluwarsa ============================
  @Cron('*/10 * * * *')
  async handleCron(): Promise<void> {
    if (String(this.config.get('SCHEDULER_ENABLED') ?? 'true') === 'false') return;
    try {
      const count = await this.expireDueRequests();
      if (count > 0) this.logger.log(`${count} request trip kedaluwarsa`);
    } catch (error) {
      this.logger.error('Penjadwal request trip gagal', error instanceof Error ? error.stack : String(error));
    }
  }

  // OPEN -> EXPIRED setelah expires_at, bersama penawaran yang masih menggantung: satu transaksi
  async expireDueRequests(limit = 200): Promise<number> {
    return await this.dataSource.transaction(async (manager) => {
      const rows = returningRows<{ id: string }>(await manager.query(
        `UPDATE trip_requests SET status = 'EXPIRED', updated_at = NOW()
          WHERE id IN (
            SELECT id FROM trip_requests
             WHERE status = 'OPEN' AND expires_at <= NOW() AND deleted_at IS NULL
             ORDER BY expires_at ASC LIMIT $1 FOR UPDATE SKIP LOCKED)
        RETURNING id`,
        [limit],
      ));
      if (rows.length > 0) {
        await manager.query(
          `UPDATE trip_offers SET status = 'EXPIRED', updated_at = NOW()
            WHERE request_id = ANY($1::uuid[]) AND status = 'SUBMITTED'`,
          [rows.map((r) => r.id)],
        );
      }
      return rows.length;
    });
  }

  // ============================ bantu ============================
  private assertStartDate(startDate: string): void {
    if (startDate < addDaysWib(MIN_DAYS_AHEAD)) {
      throw err(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, `Tanggal berangkat minimal ${MIN_DAYS_AHEAD} hari dari sekarang`);
    }
  }

  private expiresAtFor(startDate: string): Date {
    return startOfDayWib(shiftDateOnly(startDate, -CLOSE_DAYS_BEFORE_START));
  }

  private assertOpen(request: TripRequest): void {
    if (request.status !== TripRequestStatus.OPEN || request.expiresAt.getTime() <= Date.now()) {
      throw err(HttpStatus.CONFLICT, ErrorCode.REQUEST_STATUS_INVALID, 'Request ini sudah tidak terbuka');
    }
  }

  private async assertReferences(manager: EntityManager, destinationId?: string, vehicleTypeId?: string): Promise<void> {
    if (destinationId && !(await manager.getRepository(Destination).existsBy({ id: destinationId }))) {
      throw err(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'Destinasi tidak ditemukan');
    }
    if (vehicleTypeId && !(await manager.getRepository(VehicleType).existsBy({ id: vehicleTypeId }))) {
      throw err(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'Tipe kendaraan tidak ditemukan');
    }
  }

  private async assertVehicleFits(manager: EntityManager, vehicleTypeId: string, peopleCount: number): Promise<void> {
    const vehicle = await manager.getRepository(VehicleType).findOneBy({ id: vehicleTypeId });
    if (!vehicle) throw err(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'Tipe kendaraan tidak ditemukan');
    if (vehicle.seatCount < peopleCount) {
      throw err(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, `Kendaraan hanya memuat ${vehicle.seatCount} orang, sedangkan request untuk ${peopleCount} orang`);
    }
  }

  private async requireBureau(userId: string): Promise<Bureau> {
    const bureau = await this.dataSource.getRepository(Bureau).findOneBy({ userId });
    if (!bureau) throw notFound('Profil Biro');
    return bureau;
  }

  // Request orang lain dibuat tampak "tidak ada" (404)
  private async ownRequest(manager: EntityManager, userId: string, id: string): Promise<TripRequest> {
    const request = await manager.getRepository(TripRequest).findOne({ where: { id, userId }, relations: { destination: true } });
    if (!request) throw notFound('Request');
    return request;
  }

  private async lockOwnRequest(manager: EntityManager, userId: string, id: string): Promise<TripRequest> {
    const request = await manager.getRepository(TripRequest).findOne({ where: { id, userId }, lock: { mode: 'pessimistic_write' } });
    if (!request) throw notFound('Request');
    return request;
  }

  private async lockOwnOffer(manager: EntityManager, bureauId: string, offerId: string): Promise<TripOffer> {
    const offer = await manager.getRepository(TripOffer).findOne({ where: { id: offerId, bureauId }, lock: { mode: 'pessimistic_write' } });
    if (!offer) throw notFound('Penawaran');
    return offer;
  }

  // Menolak semua penawaran aktif (kecuali yang dikecualikan) dan memberi tahu Biro-nya
  private async rejectSubmittedOffers(manager: EntityManager, requestId: string, exceptId: string | null, reason: string): Promise<number> {
    const rejected = returningRows<{ id: string; bureau_user_id: string }>(await manager.query(
      `UPDATE trip_offers o SET status = 'REJECTED', updated_at = NOW()
         FROM bureaus b
        WHERE o.bureau_id = b.id AND o.request_id = $1 AND o.status = 'SUBMITTED'
          AND ($2::uuid IS NULL OR o.id <> $2::uuid)
      RETURNING o.id, b.user_id AS bureau_user_id`,
      [requestId, exceptId],
    ));
    for (const offer of rejected) {
      await this.notifications.create(
        {
          userId: offer.bureau_user_id,
          type: NotificationType.OFFER_REJECTED,
          title: 'Penawaran tidak dipilih',
          body: reason,
          refType: NotificationRefType.OFFER,
          refId: offer.id,
        },
        manager,
      );
    }
    return rejected.length;
  }

  private async offerCounts(requestIds: string[]): Promise<Map<string, number>> {
    if (requestIds.length === 0) return new Map();
    const rows: { request_id: string; count: number }[] = await this.dataSource.query(
      `SELECT request_id, COUNT(*)::int AS count FROM trip_offers
        WHERE request_id = ANY($1::uuid[]) AND status IN ('SUBMITTED', 'ACCEPTED') AND deleted_at IS NULL GROUP BY request_id`,
      [requestIds],
    );
    return new Map(rows.map((r) => [r.request_id, r.count]));
  }

  private toDestination(d: Destination) {
    return { id: d.id, name: d.name, province: d.province, city: d.city };
  }

  private toRequestView(r: TripRequest) {
    return {
      id: r.id,
      destinationId: r.destinationId,
      vehicleTypeId: r.vehicleTypeId,
      peopleCount: r.peopleCount,
      durationDays: r.durationDays,
      startDate: r.startDate,
      places: r.places,
      notes: r.notes,
      status: r.status,
      expiresAt: r.expiresAt,
      createdAt: r.createdAt,
    };
  }

  private toOfferView(o: TripOffer) {
    return {
      id: o.id,
      requestId: o.requestId,
      vehicleTypeId: o.vehicleTypeId,
      pricePerPerson: o.pricePerPerson,
      facilities: o.facilities,
      description: o.description,
      rundownUrl: o.rundownImagePath ? `/offers/${o.id}/rundown` : null,
      status: o.status,
      revisionCount: o.revisionCount,
      createdAt: o.createdAt,
    };
  }
}
