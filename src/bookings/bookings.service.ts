import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { randomInt } from 'crypto';
import { DataSource, In, type EntityManager, Repository } from 'typeorm';
import { Booking } from './entities/booking.entity.js';
import { BookingPassenger } from './entities/booking-passenger.entity.js';
import { Payment } from './entities/payment.entity.js';
import { BookingStatus, BookingTab, PaymentStatus, RefundStatus } from './enums/booking.enums.js';
import { CreateBookingDto } from './dto/create-booking.dto.js';
import { BookingQueryDto } from './dto/booking-query.dto.js';
import { CancelBookingDto } from './dto/cancel-booking.dto.js';
import { UpdatePassengerDto } from './dto/update-passenger.dto.js';
import { BookingLogsService } from './booking-logs.service.js';
import { MidtransGatewayService } from './midtrans-gateway.service.js';
import { effectiveStatus, evaluateCancellation } from './booking-policy.js';
import {
  BOOKING_CODE_ALPHABET,
  BOOKING_CODE_SUFFIX_LENGTH,
  DEFAULT_PAYMENT_HOURS,
  GROUP_BOOKING_THRESHOLD,
} from './booking.constants.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { TripImage } from '../trips/entities/trip-image.entity.js';
import { TripPickupPoint } from '../trips/entities/trip-pickup-point.entity.js';
import { TripStatus } from '../trips/enums/trip-status.enum.js';
import { TripSeatsService } from '../trips/trip-seats.service.js';
import { tripImageUrl } from '../trips/trip-view.service.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';
import { User } from '../user/entities/user.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationRefType, NotificationType } from '../notifications/enums/notification-type.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { paginate, toSkipTake } from '../common/utils/paginate.util.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';
import { todayWib } from '../common/utils/wib-date.util.js';

// Data minimal untuk membuat pesanan (dipakai POST /bookings dan booking otomatis dari ACC Request Trip)
export interface NewBookingInput {
  tripId: string;
  participantCount: number;
  pickupPointId?: string;
  notes?: string;
}

export interface PassengerInput {
  fullName: string;
  phone: string | null;
}

const notFound = (message: string) =>
  new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, message);

@Injectable()
export class BookingsService {
  constructor(
    @InjectRepository(Booking) private readonly bookingRepository: Repository<Booking>,
    @InjectRepository(Payment) private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(TripImage) private readonly imageRepository: Repository<TripImage>,
    @InjectRepository(User) private readonly userRepository: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly seats: TripSeatsService,
    private readonly logs: BookingLogsService,
    private readonly notifications: NotificationsService,
    private readonly gateway: MidtransGatewayService,
    private readonly config: ConfigService,
  ) {}

  // ============================================================
  //  MEMBUAT PESANAN  (POST /bookings)
  // ============================================================
  // Masalah yang harus dipecahkan: kursi tersisa 1, tetapi 5 orang menekan "Pesan" di detik yang sama.
  //
  // Cara kerja: baris trip DIKUNCI (SELECT ... FOR UPDATE) di dalam transaction.
  //   - Orang pertama yang mendapat kunci menghitung kursi, melihat masih ada 1, lalu menyimpan pesanan.
  //   - Orang kedua sampai kelima MENUNGGU di depan kunci (hanya sepersekian detik).
  //   - Begitu kunci dilepas, orang kedua menghitung ulang: kursi 0 -> ditolak "trip sudah penuh".
  // Yang tercepat mendapat kursi, tidak ada kursi terjual dobel (oversell).
  // Penghitungan dan penyimpanan terjadi di dalam kunci yang sama, tidak ada celah di antaranya.
  async create(userId: string, dto: CreateBookingDto) {
    const passengers = await this.resolvePassengers(userId, dto);
    const paymentSeconds = this.paymentSeconds();

    let bookingId: string;
    try {
      bookingId = await this.dataSource.transaction((manager) => this.createWithin(manager, userId, dto, passengers, paymentSeconds));
    } catch (error) {
      return rethrowDbError(error);
    }

    return {
      message: 'Pesanan dibuat. Selesaikan pembayaran sebelum batas waktu agar kursi Anda tidak hangus.',
      booking: await this.findMine(userId, bookingId),
    };
  }

  // Isi pembuatan pesanan, dipakai POST /bookings DAN ACC Request Trip (booking otomatis).
  // Harus dipanggil di dalam transaksi (manager). Mengembalikan id pesanan.
  async createWithin(
    manager: EntityManager,
    userId: string,
    dto: NewBookingInput,
    passengers: PassengerInput[],
    paymentSeconds: number = this.paymentSeconds(),
  ): Promise<string> {
    // 1. Kunci trip. Semua pemesan trip yang sama antre di sini.
    const trip = await manager
      .getRepository(Trip)
      .findOne({ where: { id: dto.tripId }, lock: { mode: 'pessimistic_write' } });

    if (!trip || trip.isHidden) throw notFound('Trip tidak ditemukan');

    // 2. Apakah trip boleh dipesan sekarang?
    await this.assertBookable(manager, trip, userId);

    // 3. Titik jemput harus milik trip ini
    if (dto.pickupPointId) {
      const point = await manager
        .getRepository(TripPickupPoint)
        .findOneBy({ id: dto.pickupPointId, tripId: trip.id });
      if (!point) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_ERROR,
          'Titik jemput tidak ditemukan pada trip ini',
          [{ field: 'pickupPointId', message: 'Titik jemput tidak ditemukan pada trip ini' }],
        );
      }
    }

    // 4. Satu pesanan "menunggu bayar" per orang per trip (mencegah menahan banyak kursi tanpa membayar)
    const open: unknown[] = await manager.query(
      `SELECT 1 FROM bookings
        WHERE trip_id = $1 AND user_id = $2 AND deleted_at IS NULL
          AND status = 'PENDING_PAYMENT' AND expires_at > NOW() LIMIT 1`,
      [trip.id, userId],
    );
    if (open.length > 0) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.BOOKING_PENDING_EXISTS,
        'Anda masih punya pesanan yang menunggu pembayaran untuk trip ini. Bayar atau batalkan dulu.',
      );
    }

    // 5. Hitung kursi DI DALAM kunci
    const reserved = await this.seats.countReserved(trip.id, manager);
    const left = trip.capacity - reserved;
    if (dto.participantCount > left) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.SEAT_NOT_ENOUGH,
        left <= 0
          ? 'Maaf, trip sudah penuh. Kursi terakhir baru saja dipesan orang lain.'
          : `Kursi tidak cukup. Tersisa ${left} kursi, Anda memesan ${dto.participantCount}.`,
      );
    }

    // 6. Simpan. Waktu batas bayar memakai jam database, sama dengan perhitungan kursi.
    const [{ t }]: { t: Date }[] = await manager.query(
      `SELECT NOW() + ($1::float8 * interval '1 second') AS t`,
      [paymentSeconds],
    );

    const bookingRepo = manager.getRepository(Booking);
    const booking = await bookingRepo.save(
      bookingRepo.create({
        bookingCode: await this.uniqueBookingCode(manager, trip.departureDate),
        userId,
        tripId: trip.id,
        pickupPointId: dto.pickupPointId ?? null,
        participantCount: dto.participantCount,
        // Harga SELALU dari server
        totalAmount: Math.round(trip.price * dto.participantCount * 100) / 100,
        status: BookingStatus.PENDING_PAYMENT,
        expiresAt: t,
        notes: dto.notes?.trim() || null,
      }),
    );

    const passengerRepo = manager.getRepository(BookingPassenger);
    await passengerRepo.save(
      passengers.map((p) => passengerRepo.create({ bookingId: booking.id, fullName: p.fullName, phone: p.phone })),
    );

    await this.logs.record(manager, {
      bookingId: booking.id,
      actorId: userId,
      toStatus: BookingStatus.PENDING_PAYMENT,
      note: 'Pesanan dibuat',
    });

    return booking.id;
  }

  private paymentSeconds(): number {
    return Number(this.config.get('BOOKING_PAYMENT_HOURS') ?? DEFAULT_PAYMENT_HOURS) * 3600;
  }

  // ============================================================
  //  PESANAN SAYA  (GET /bookings, GET /bookings/:id)
  // ============================================================
  async findAllMine(userId: string, query: BookingQueryDto) {
    const { skip, take } = toSkipTake(query);

    const qb = this.bookingRepository
      .createQueryBuilder('b')
      .innerJoinAndSelect('b.trip', 't')
      .innerJoinAndSelect('t.destination', 'd')
      .where('b.userId = :userId', { userId })
      .orderBy('b.createdAt', 'DESC')
      .skip(skip)
      .take(take);

    const today = todayWib();
    switch (query.tab) {
      case BookingTab.WAITING:
        qb.andWhere(`b.status = 'PENDING_PAYMENT' AND b.expiresAt > NOW()`);
        break;
      case BookingTab.ACTIVE:
        qb.andWhere(`b.status = 'PAID' AND t.returnDate >= :today`, { today });
        break;
      case BookingTab.DONE:
        qb.andWhere(`b.status = 'PAID' AND t.returnDate < :today`, { today });
        break;
      case BookingTab.CANCELLED:
        qb.andWhere(
          `(b.status IN ('CANCELLED', 'EXPIRED') OR (b.status = 'PENDING_PAYMENT' AND b.expiresAt <= NOW()))`,
        );
        break;
    }

    const [rows, total] = await qb.getManyAndCount();
    const covers = await this.coverImages(rows.map((row) => row.tripId));

    const items = rows.map((row) => ({
      id: row.id,
      // Kode booking baru ditampilkan setelah lunas
      bookingCode: row.paidAt ? row.bookingCode : null,
      status: effectiveStatus(row.status, row.expiresAt),
      participantCount: row.participantCount,
      totalAmount: row.totalAmount,
      expiresAt: row.expiresAt,
      secondsLeft: this.secondsLeft(row),
      paidAt: row.paidAt,
      refundStatus: row.refundStatus,
      createdAt: row.createdAt,
      trip: {
        id: row.trip.id,
        title: row.trip.title,
        departureDate: row.trip.departureDate,
        returnDate: row.trip.returnDate,
        destination: row.trip.destination.name,
        coverImageUrl: covers.get(row.tripId) ?? null,
      },
    }));

    return paginate(items, total, query.page, query.limit);
  }

  async findMine(userId: string, id: string) {
    // Pesanan orang lain dibuat tampak "tidak ada" (404), bukan "dilarang" (403)
    const booking = await this.bookingRepository.findOne({
      where: { id, userId },
      relations: { trip: { destination: true, bureau: true }, passengers: true, pickupPoint: true },
    });
    if (!booking) throw notFound('Pesanan tidak ditemukan');

    const payment = await this.paymentRepository.findOne({
      where: { bookingId: id },
      order: { createdAt: 'DESC' },
    });
    const covers = await this.coverImages([booking.tripId]);
    const status = effectiveStatus(booking.status, booking.expiresAt);

    return {
      id: booking.id,
      bookingCode: booking.paidAt ? booking.bookingCode : null,
      status,
      participantCount: booking.participantCount,
      totalAmount: booking.totalAmount,
      expiresAt: booking.expiresAt,
      secondsLeft: this.secondsLeft(booking),
      paidAt: booking.paidAt,
      notes: booking.notes,
      // Bisa membayar selama masih menunggu pembayaran dan batas waktu belum lewat
      canPay: status === BookingStatus.PENDING_PAYMENT,
      cancellation: {
        cancelledAt: booking.cancelledAt,
        reason: booking.cancelReason,
        refundAmount: booking.refundAmount,
        refundStatus: booking.refundStatus,
      },
      trip: {
        id: booking.trip.id,
        title: booking.trip.title,
        departureDate: booking.trip.departureDate,
        returnDate: booking.trip.returnDate,
        departureTime: booking.trip.departureTime,
        destination: booking.trip.destination.name,
        bureauName: booking.trip.bureau.companyName,
        coverImageUrl: covers.get(booking.tripId) ?? null,
      },
      pickupPoint: booking.pickupPoint
        ? {
            id: booking.pickupPoint.id,
            name: booking.pickupPoint.name,
            address: booking.pickupPoint.address,
            mapUrl: booking.pickupPoint.mapUrl,
            pickupTime: booking.pickupPoint.pickupTime,
          }
        : null,
      passengers: [...booking.passengers]
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((p) => ({ id: p.id, fullName: p.fullName, phone: p.phone, isCheckedIn: p.isCheckedIn })),
      payment: payment
        ? {
            orderId: payment.orderId,
            // SETTLEMENT di database ditampilkan sebagai PAID
            status: payment.status === PaymentStatus.SETTLEMENT ? 'PAID' : payment.status,
            paidAt: payment.paidAt,
          }
        : null,
      createdAt: booking.createdAt,
    };
  }

  // ============================================================
  //  PEMBATALAN OLEH WISATAWAN
  // ============================================================
  // Dipanggil UI sebelum konfirmasi: menampilkan nominal refund (FR-W09)
  async cancelPreview(userId: string, id: string) {
    const booking = await this.bookingRepository.findOneBy({ id, userId });
    if (!booking) throw notFound('Pesanan tidak ditemukan');

    const trip = await this.dataSource.getRepository(Trip).findOne({where: { id: booking.tripId }, withDeleted: true});
    if (!trip) throw notFound('Trip pesanan tidak ditemukan');
    
    const anyCheckedIn =
      (await this.dataSource.getRepository(BookingPassenger).countBy({ bookingId: id, isCheckedIn: true })) > 0;

    const policy = evaluateCancellation({
      status: booking.status,
      paymentWindowOver: booking.expiresAt.getTime() <= Date.now(),
      totalAmount: booking.totalAmount,
      departureDate: trip!.departureDate,
      anyCheckedIn,
      today: todayWib(),
    });

    return {
      canCancel: policy.allowed,
      reason: policy.reason ?? null,
      refundPercent: policy.refundPercent,
      refundAmount: policy.refundAmount,
      refundDeadline: booking.status === BookingStatus.PAID ? policy.deadlineDate : null,
      requiresRefundAccount: booking.status === BookingStatus.PAID,
    };
  }

  async cancel(userId: string, id: string, dto: CancelBookingDto) {
    const result = await this.dataSource.transaction(async (manager) => {
      // Kunci pesanan: pembatalan, pembayaran masuk, dan check-in tidak bisa saling menimpa
      const booking = await manager
        .getRepository(Booking)
        .findOne({ where: { id, userId }, lock: { mode: 'pessimistic_write' } });
      if (!booking) throw notFound('Pesanan tidak ditemukan');

      const trip = await manager.getRepository(Trip).findOneBy({ id: booking.tripId });
      const anyCheckedIn =
        (await manager.getRepository(BookingPassenger).countBy({ bookingId: id, isCheckedIn: true })) > 0;

      const policy = evaluateCancellation({
        status: booking.status,
        paymentWindowOver: booking.expiresAt.getTime() <= Date.now(),
        totalAmount: booking.totalAmount,
        departureDate: trip!.departureDate,
        anyCheckedIn,
        today: todayWib(),
      });
      if (!policy.allowed) {
        throw new AppException(HttpStatus.CONFLICT, policy.code ?? ErrorCode.CONFLICT, policy.reason ?? 'Pesanan tidak dapat dibatalkan');
      }

      const wasPaid = booking.status === BookingStatus.PAID;
      const refundAccount = dto.refundAccount?.trim();
      if (wasPaid && !refundAccount) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_ERROR,
          'Isi rekening/e-wallet tujuan refund',
          [{ field: 'refundAccount', message: 'Isi rekening/e-wallet tujuan refund' }],
        );
      }

      const fromStatus = booking.status;
      booking.status = BookingStatus.CANCELLED;
      booking.cancelledAt = new Date();
      booking.cancelReason = dto.reason?.trim() || null;
      if (wasPaid) {
        booking.refundAmount = policy.refundAmount;
        booking.refundStatus = RefundStatus.PENDING;
        booking.refundAccount = refundAccount!;
      }
      await manager.getRepository(Booking).save(booking);

      // Transaksi pembayaran yang masih menggantung ditutup
      const paymentRepo = manager.getRepository(Payment);
      const pending = await paymentRepo.findBy({ bookingId: id, status: PaymentStatus.PENDING });
      if (pending.length > 0) {
        await paymentRepo.update({ bookingId: id, status: PaymentStatus.PENDING }, { status: PaymentStatus.EXPIRED });
      }

      await this.logs.record(manager, {
        bookingId: id,
        actorId: userId,
        fromStatus,
        toStatus: BookingStatus.CANCELLED,
        note: wasPaid
          ? `Dibatalkan Wisatawan (refund ${policy.refundPercent}% = Rp ${policy.refundAmount})`
          : 'Dibatalkan Wisatawan sebelum bayar',
      });

      // Biro hanya perlu tahu jika peserta yang sudah lunas membatalkan
      if (wasPaid) {
        const bureau = await manager.getRepository(Bureau).findOneBy({ id: trip!.bureauId });
        if (bureau) {
          await this.notifications.create(
            {
              userId: bureau.userId,
              type: NotificationType.BOOKING_CANCELLED,
              title: 'Peserta membatalkan pesanan',
              body: `${booking.participantCount} peserta pada "${trip!.title}" dibatalkan. Kursi tersedia kembali.`,
              refType: NotificationRefType.BOOKING,
              refId: booking.id,
            },
            manager,
          );
        }
      }

      return { refundAmount: wasPaid ? policy.refundAmount : 0, wasPaid, orderIds: pending.map((p) => p.orderId) };
    });

    // Setelah commit: tutup juga transaksi di Midtrans (upaya terbaik)
    await Promise.all(result.orderIds.map((orderId) => this.gateway.cancelTransaction(orderId)));

    return {
      message: result.wasPaid
        ? `Pesanan dibatalkan. Refund Rp ${result.refundAmount} akan diproses Admin.`
        : 'Pesanan dibatalkan.',
      booking: await this.findMine(userId, id),
    };
  }

  // ============================================================
  //  bantu
  // ============================================================
  // Data peserta. Pesanan <= 10 orang: wajib lengkap (atau 1 orang = dari profil, FR-W06).
  // Pesanan GRUP (> 10 orang): pemesan cukup mengisi sebagian (atau tidak sama sekali = pemesan menjadi
  // peserta pertama), sisanya diisi "Peserta N" dan bisa dilengkapi lewat PATCH /bookings/:id/passengers/:passengerId.
  async resolvePassengers(
    userId: string,
    dto: { participantCount: number; passengers?: { fullName: string; phone?: string }[] },
    manager?: EntityManager,
    // lenient = booking otomatis (mis. dari ACC Request Trip): data peserta belum ada, jadi pemesan menjadi
    // peserta pertama dan sisanya "Peserta N" berapa pun jumlahnya
    lenient = false,
  ): Promise<PassengerInput[]> {
    const count = dto.participantCount;
    const supplied = (dto.passengers ?? []).map((p) => ({ fullName: p.fullName.trim(), phone: p.phone ?? null }));
    const mismatch = (message: string) =>
      new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, message, [{ field: 'passengers', message }]);

    if (supplied.length > count) throw mismatch(`Data peserta tidak boleh lebih dari ${count}`);
    if (supplied.length === count) return supplied;

    const isGroup = lenient || count > GROUP_BOOKING_THRESHOLD;
    if (supplied.length > 0 && !isGroup) throw mismatch(`Data peserta harus berjumlah ${count}`);
    if (supplied.length === 0 && count !== 1 && !isGroup) throw mismatch('Isi data seluruh peserta');

    const list = [...supplied];
    if (list.length === 0) {
      const user = manager
        ? await manager.getRepository(User).findOneBy({ id: userId })
        : await this.userRepository.findOneBy({ id: userId });
      if (!user) throw notFound('User tidak ditemukan');
      list.push({ fullName: user.name, phone: user.phone });
    }
    while (list.length < count) list.push({ fullName: `Peserta ${list.length + 1}`, phone: null });
    return list;
  }

  // Melengkapi/mengubah data satu peserta (PATCH). Hanya pemesan, hanya sebelum peserta check-in
  // dan sebelum trip berakhir.
  async updatePassenger(userId: string, bookingId: string, passengerId: string, dto: UpdatePassengerDto) {
    if (dto.fullName === undefined && dto.phone === undefined) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'Tidak ada data yang diubah');
    }

    return await this.dataSource.transaction(async (manager) => {
      const booking = await manager.getRepository(Booking).findOne({
        where: { id: bookingId, userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!booking) throw notFound('Pesanan tidak ditemukan');

      const trip = await manager
        .getRepository(Trip)
        .findOne({ where: { id: booking.tripId }, withDeleted: true });
      const status = effectiveStatus(booking.status, booking.expiresAt);

      if (
        ![BookingStatus.PENDING_PAYMENT, BookingStatus.PAID].includes(status) ||
        !trip ||
        trip.status === TripStatus.COMPLETED
      ) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.BOOKING_STATUS_INVALID,
          'Data peserta pesanan ini sudah tidak bisa diubah',
        );
      }

      const passengerRepo = manager.getRepository(BookingPassenger);
      const passenger = await passengerRepo.findOneBy({ id: passengerId, bookingId });
      if (!passenger) throw notFound('Peserta tidak ditemukan');
      if (passenger.isCheckedIn) {
        throw new AppException(
          HttpStatus.CONFLICT,
          ErrorCode.BOOKING_STATUS_INVALID,
          'Peserta yang sudah check-in tidak bisa diubah',
        );
      }

      if (dto.fullName !== undefined) passenger.fullName = dto.fullName.trim();
      if (dto.phone !== undefined) passenger.phone = dto.phone;
      await passengerRepo.save(passenger);
      return { id: passenger.id, fullName: passenger.fullName, phone: passenger.phone };
    });
  }

  private async assertBookable(manager: EntityManager, trip: Trip, userId: string) {
    // Trip custom (hasil Request Trip) hanya untuk pemiliknya
    if (trip.isCustom && trip.ownerUserId !== userId) throw notFound('Trip tidak ditemukan');

    if (trip.status === TripStatus.CLOSED) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.REGISTRATION_CLOSED, 'Pendaftaran trip ini sudah ditutup');
    }
    if (trip.status !== TripStatus.PUBLISHED) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.TRIP_NOT_BOOKABLE, 'Trip ini tidak menerima pemesanan');
    }

    const today = todayWib();
    if (today < trip.registrationOpenDate) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.REGISTRATION_CLOSED, `Pendaftaran baru dibuka pada ${trip.registrationOpenDate}`);
    }
    if (today > trip.registrationCloseDate || today >= trip.departureDate) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.REGISTRATION_CLOSED, 'Pendaftaran trip ini sudah ditutup');
    }

    // Biro harus masih terverifikasi dan aktif (BR-07, BR-12)
    const bureau = await manager
      .getRepository(Bureau)
      .findOne({ where: { id: trip.bureauId }, relations: { user: true } });
    if (!bureau || bureau.verificationStatus !== VerificationStatus.VERIFIED || !bureau.user?.isActive) {
      throw notFound('Trip tidak ditemukan');
    }
  }

  // Kode contoh: TRZ-20261220-K7M2QA  (tanggal = tanggal berangkat, mudah dikelompokkan Biro)
  private async uniqueBookingCode(manager: EntityManager, departureDate: string): Promise<string> {
    const day = departureDate.replace(/-/g, '');

    for (let attempt = 0; attempt < 5; attempt++) {
      let suffix = '';
      for (let i = 0; i < BOOKING_CODE_SUFFIX_LENGTH; i++) {
        suffix += BOOKING_CODE_ALPHABET[randomInt(BOOKING_CODE_ALPHABET.length)];
      }
      const code = `TRZ-${day}-${suffix}`;
      if ((await manager.getRepository(Booking).countBy({ bookingCode: code })) === 0) return code;
    }
    throw new AppException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, 'Gagal membuat kode booking, coba lagi');
  }

  private secondsLeft(booking: Pick<Booking, 'status' | 'expiresAt'>): number | null {
    if (booking.status !== BookingStatus.PENDING_PAYMENT) return null;
    return Math.max(0, Math.floor((booking.expiresAt.getTime() - Date.now()) / 1000));
  }

  private async coverImages(tripIds: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (tripIds.length === 0) return map;

    const images = await this.imageRepository.find({ where: { tripId: In(tripIds), isPrimary: true } });
    for (const image of images) map.set(image.tripId, tripImageUrl(image.tripId, image.id));
    return map;
  }
}
