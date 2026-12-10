import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { BookingsService } from './bookings.service.js';
import { BookingLogsService } from './booking-logs.service.js';
import { MidtransGatewayService } from './midtrans-gateway.service.js';
import { Booking } from './entities/booking.entity.js';
import { BookingPassenger } from './entities/booking-passenger.entity.js';
import { Payment } from './entities/payment.entity.js';
import { BookingStatus, PaymentStatus } from './enums/booking.enums.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { TripImage } from '../trips/entities/trip-image.entity.js';
import { TripPickupPoint } from '../trips/entities/trip-pickup-point.entity.js';
import { TripStatus } from '../trips/enums/trip-status.enum.js';
import { TripSeatsService } from '../trips/trip-seats.service.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';
import { User } from '../user/entities/user.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { addDaysWib } from '../common/utils/wib-date.util.js';

type Mock = ReturnType<typeof vi.fn>;

describe('BookingsService', () => {
  let service: BookingsService;

  // ---------- repository palsu per entity ----------
  const repos = new Map<unknown, Record<string, Mock>>();
  const repo = (entity: unknown) => {
    if (!repos.has(entity)) {
      repos.set(entity, {
        find: vi.fn().mockResolvedValue([]),
        findOne: vi.fn(),
        findOneBy: vi.fn(),
        findBy: vi.fn().mockResolvedValue([]),
        countBy: vi.fn().mockResolvedValue(0),
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn((x) => ({ ...x })),
        save: vi.fn(async (x) => (Array.isArray(x) ? x : { id: 'b-new', ...x })),
        update: vi.fn(),
        createQueryBuilder: vi.fn(),
      });
    }
    return repos.get(entity)!;
  };

  const queryMock = vi.fn();
  const manager = { getRepository: vi.fn((e: unknown) => repo(e)), query: queryMock };
  const dataSource = {
    transaction: vi.fn((cb: (m: unknown) => unknown) => cb(manager)),
    getRepository: vi.fn((e: unknown) => repo(e)),
  };
  const seats = { countReserved: vi.fn() };
  const logs = { record: vi.fn() };
  const notifications = { create: vi.fn() };
  const gateway = { cancelTransaction: vi.fn() };
  const config = { get: vi.fn() };

  let trip: Record<string, unknown>;
  const dto = { tripId: 't1', participantCount: 2, passengers: [{ fullName: 'Rani' }, { fullName: 'Budi' }] };

  beforeEach(async () => {
    repos.clear();
    vi.clearAllMocks();
    config.get.mockReset();
    dataSource.transaction.mockImplementation((cb: (m: unknown) => unknown) => cb(manager));

    trip = {
      id: 't1', title: 'Bromo Sunrise', status: TripStatus.PUBLISHED, isHidden: false, isCustom: false, ownerUserId: null,
      capacity: 10, price: 850000, bureauId: 'bureau-1',
      registrationOpenDate: addDaysWib(-1), registrationCloseDate: addDaysWib(10), departureDate: addDaysWib(20),
    };
    repo(Trip).findOne.mockResolvedValue(trip);
    repo(Bureau).findOne.mockResolvedValue({ id: 'bureau-1', verificationStatus: VerificationStatus.VERIFIED, user: { isActive: true } });
    seats.countReserved.mockResolvedValue(0);
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM bookings')) return []; // tidak ada pesanan menunggu
      return [{ t: new Date(Date.now() + 12 * 3600 * 1000) }]; // NOW() + 12 jam
    });
    // findMine() dipanggil di akhir create(): kembalikan pesanan utuh
    repo(Booking).findOne.mockResolvedValue(null);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookingsService,
        { provide: getRepositoryToken(Booking), useValue: repo(Booking) },
        { provide: getRepositoryToken(Payment), useValue: repo(Payment) },
        { provide: getRepositoryToken(TripImage), useValue: repo(TripImage) },
        { provide: getRepositoryToken(User), useValue: repo(User) },
        { provide: DataSource, useValue: dataSource },
        { provide: TripSeatsService, useValue: seats },
        { provide: BookingLogsService, useValue: logs },
        { provide: NotificationsService, useValue: notifications },
        { provide: MidtransGatewayService, useValue: gateway },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();
    service = module.get(BookingsService);
  });

  // Mengambil error yang dilempar. GAGAL jika ternyata tidak melempar apa pun
  // (supaya test tidak lolos diam-diam).
  const errorOf = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error as { status: number; getResponse: () => Record<string, string> };
    }
    throw new Error('Seharusnya melempar error, tetapi berhasil');
  };

  // findMine() di akhir create() mencari pesanan yang baru dibuat; untuk test create kita abaikan hasil itu
  const createAndIgnoreView = async (input = dto, userId = 'u1') => {
    vi.spyOn(service, 'findMine').mockResolvedValue({ id: 'b-new' } as never);
    return await service.create(userId, input);
  };

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ===================== MEMBUAT PESANAN =====================
  describe('create', () => {
    it('mengunci baris trip (FOR UPDATE) sebelum menghitung kursi', async () => {
      await createAndIgnoreView();

      expect(repo(Trip).findOne).toHaveBeenCalledWith({ where: { id: 't1' }, lock: { mode: 'pessimistic_write' } });
      // penghitungan kursi memakai manager transaksi yang sama (di dalam kunci)
      expect(seats.countReserved).toHaveBeenCalledWith('t1', manager);
    });

    it('menyimpan pesanan: harga dihitung SERVER, status menunggu bayar, kode booking, peserta, dan log', async () => {
      await createAndIgnoreView();

      const saved = repo(Booking).save.mock.calls[0][0];
      expect(saved.totalAmount).toBe(1_700_000); // 850.000 x 2
      expect(saved.status).toBe(BookingStatus.PENDING_PAYMENT);
      expect(saved.userId).toBe('u1');
      expect(saved.bookingCode).toMatch(/^TRZ-\d{8}-[A-Z2-9]{6}$/);
      expect(saved.expiresAt).toBeInstanceOf(Date);
      expect(repo(BookingPassenger).save.mock.calls[0][0]).toHaveLength(2);
      expect(logs.record).toHaveBeenCalledWith(
        manager,
        expect.objectContaining({ toStatus: BookingStatus.PENDING_PAYMENT, actorId: 'u1' }),
      );
    });

    it('batas bayar dihitung dari BOOKING_PAYMENT_HOURS (bawaan 12 jam)', async () => {
      await createAndIgnoreView();
      expect(queryMock.mock.calls.find((c) => String(c[0]).includes('NOW()') && typeof c[1]?.[0] === 'number')![1]).toEqual([12 * 3600]);

      queryMock.mockClear();
      config.get.mockReturnValue('0.5');
      await createAndIgnoreView();
      expect(queryMock.mock.calls.find((c) => String(c[0]).includes('NOW()') && typeof c[1]?.[0] === 'number')![1]).toEqual([1800]);
    });

    it('kursi sisa 0 -> 409 SEAT_NOT_ENOUGH "trip sudah penuh"', async () => {
      seats.countReserved.mockResolvedValue(10);

      const error = await errorOf(createAndIgnoreView());

      expect(error.status).toBe(409);
      expect(error.getResponse()).toMatchObject({ errorCode: 'SEAT_NOT_ENOUGH' });
      expect(error.getResponse().message).toContain('penuh');
      expect(repo(Booking).save).not.toHaveBeenCalled();
    });

    it('kursi sisa 1 tetapi memesan 2 -> pesan menyebut sisa kursi', async () => {
      seats.countReserved.mockResolvedValue(9);

      const error = await errorOf(createAndIgnoreView());

      expect(error.getResponse().message).toContain('Tersisa 1');
      expect(repo(Booking).save).not.toHaveBeenCalled();
    });

    // ----- inti permintaan: 5 orang berebut 1 kursi -----
    it('5 orang memesan 1 kursi terakhir BERSAMAAN: hanya 1 berhasil, 4 lainnya "trip penuh"', async () => {
      trip.capacity = 5;
      let reserved = 4; // sisa tepat 1 kursi

      // Meniru kunci database: transaksi dijalankan SATU PER SATU, yang lain menunggu antrean
      let queue: Promise<unknown> = Promise.resolve();
      dataSource.transaction.mockImplementation((cb: (m: unknown) => unknown) => {
        const run = queue.then(() => cb(manager));
        queue = run.catch(() => undefined);
        return run;
      });
      seats.countReserved.mockImplementation(async () => reserved);
      repo(Booking).save.mockImplementation(async (x: { participantCount: number }) => {
        reserved += x.participantCount; // pesanan yang tersimpan langsung menahan kursi
        return { id: `b-${reserved}`, ...x };
      });

      vi.spyOn(service, 'findMine').mockResolvedValue({ id: 'ok' } as never);
      const one = (name: string) =>
        service.create(`user-${name}`, { tripId: 't1', participantCount: 1, passengers: [{ fullName: name }] });

      const results = await Promise.allSettled(['a', 'b', 'c', 'd', 'e'].map(one));

      const success = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(success).toHaveLength(1);
      expect(rejected).toHaveLength(4);
      for (const r of rejected) {
        expect(r.reason.getResponse()).toMatchObject({ errorCode: 'SEAT_NOT_ENOUGH' });
      }
      expect(reserved).toBe(5); // tidak pernah melebihi kapasitas
    });

    it('trip tersembunyi atau tidak ada -> 404', async () => {
      repo(Trip).findOne.mockResolvedValue({ ...trip, isHidden: true });
      await expect(createAndIgnoreView()).rejects.toMatchObject({ status: 404 });

      repo(Trip).findOne.mockResolvedValue(null);
      await expect(createAndIgnoreView()).rejects.toMatchObject({ status: 404 });
    });

    it('trip bukan PUBLISHED -> 409 TRIP_NOT_BOOKABLE; CLOSED -> REGISTRATION_CLOSED', async () => {
      repo(Trip).findOne.mockResolvedValue({ ...trip, status: TripStatus.DRAFT });
      expect((await errorOf(createAndIgnoreView())).getResponse()).toMatchObject({ errorCode: 'TRIP_NOT_BOOKABLE' });

      repo(Trip).findOne.mockResolvedValue({ ...trip, status: TripStatus.CLOSED });
      expect((await errorOf(createAndIgnoreView())).getResponse()).toMatchObject({ errorCode: 'REGISTRATION_CLOSED' });
    });

    it('di luar masa pendaftaran -> 409 REGISTRATION_CLOSED', async () => {
      repo(Trip).findOne.mockResolvedValue({ ...trip, registrationOpenDate: addDaysWib(2) });
      await expect(createAndIgnoreView()).rejects.toMatchObject({ status: 409 });

      repo(Trip).findOne.mockResolvedValue({ ...trip, registrationCloseDate: addDaysWib(-1) });
      await expect(createAndIgnoreView()).rejects.toMatchObject({ status: 409 });
    });

    it('Biro belum terverifikasi atau nonaktif -> trip dianggap tidak ada (404)', async () => {
      repo(Bureau).findOne.mockResolvedValue({ verificationStatus: VerificationStatus.PENDING, user: { isActive: true } });
      await expect(createAndIgnoreView()).rejects.toMatchObject({ status: 404 });

      repo(Bureau).findOne.mockResolvedValue({ verificationStatus: VerificationStatus.VERIFIED, user: { isActive: false } });
      await expect(createAndIgnoreView()).rejects.toMatchObject({ status: 404 });
    });

    it('trip custom milik orang lain -> 404', async () => {
      repo(Trip).findOne.mockResolvedValue({ ...trip, isCustom: true, ownerUserId: 'orang-lain' });
      await expect(createAndIgnoreView()).rejects.toMatchObject({ status: 404 });
    });

    it('masih punya pesanan menunggu bayar untuk trip yang sama -> 409 BOOKING_PENDING_EXISTS', async () => {
      queryMock.mockImplementation(async (sql: string) =>
        sql.includes('FROM bookings') ? [{ '?column?': 1 }] : [{ t: new Date() }],
      );

      expect((await errorOf(createAndIgnoreView())).getResponse()).toMatchObject({ errorCode: 'BOOKING_PENDING_EXISTS' });
      expect(repo(Booking).save).not.toHaveBeenCalled();
    });

    it('titik jemput bukan milik trip -> 400', async () => {
      repo(TripPickupPoint).findOneBy.mockResolvedValue(null);

      await expect(
        createAndIgnoreView({ ...dto, pickupPointId: '11111111-1111-4111-8111-111111111111' } as never),
      ).rejects.toMatchObject({ status: 400 });
    });

    it('jumlah data peserta tidak sama dengan jumlah peserta -> 400', async () => {
      await expect(
        service.create('u1', { tripId: 't1', participantCount: 3, passengers: [{ fullName: 'A' }] }),
      ).rejects.toMatchObject({ status: 400 });
    });

    it('lebih dari 1 peserta tanpa data peserta -> 400', async () => {
      await expect(service.create('u1', { tripId: 't1', participantCount: 2 })).rejects.toMatchObject({ status: 400 });
    });

    it('1 peserta tanpa data peserta -> diisi dari profil pemesan', async () => {
      repo(User).findOneBy.mockResolvedValue({ name: 'Rani', phone: '081234567890' });
      vi.spyOn(service, 'findMine').mockResolvedValue({} as never);

      await service.create('u1', { tripId: 't1', participantCount: 1 });

      expect(repo(BookingPassenger).create).toHaveBeenCalledWith(
        expect.objectContaining({ fullName: 'Rani', phone: '081234567890' }),
      );
    });
  });

  // ===================== PESANAN SAYA =====================
  describe('findMine', () => {
    const booking = (over: Record<string, unknown> = {}) => ({
      id: 'b1', userId: 'u1', tripId: 't1', bookingCode: 'TRZ-20261220-ABC234', status: BookingStatus.PENDING_PAYMENT,
      participantCount: 2, totalAmount: 1700000, expiresAt: new Date(Date.now() + 3600_000), paidAt: null,
      refundStatus: 'NONE', createdAt: new Date(),
      trip: { id: 't1', title: 'Bromo', departureDate: '2026-12-20', returnDate: '2026-12-21', departureTime: '19:00', destination: { name: 'Bromo' }, bureau: { companyName: 'PT A' } },
      pickupPoint: null, passengers: [], ...over,
    });

    it('pesanan orang lain -> 404 (bukan 403, agar keberadaannya tidak bocor)', async () => {
      repo(Booking).findOne.mockResolvedValue(null);
      await expect(service.findMine('u-lain', 'b1')).rejects.toMatchObject({ status: 404 });
    });

    it('kode booking disembunyikan sampai lunas; canPay true selama menunggu', async () => {
      repo(Booking).findOne.mockResolvedValue(booking());

      const view = await service.findMine('u1', 'b1');

      expect(view.bookingCode).toBeNull();
      expect(view.canPay).toBe(true);
      expect(view.secondsLeft).toBeGreaterThan(0);
    });

    it('batas bayar lewat tetapi baris belum diubah penjadwal -> tampil EXPIRED, tidak bisa bayar', async () => {
      repo(Booking).findOne.mockResolvedValue(booking({ expiresAt: new Date(Date.now() - 1000) }));

      const view = await service.findMine('u1', 'b1');

      expect(view.status).toBe(BookingStatus.EXPIRED);
      expect(view.canPay).toBe(false);
    });

    it('lunas -> kode booking tampil; SETTLEMENT ditampilkan sebagai PAID; refundAccount tidak pernah ikut', async () => {
      repo(Booking).findOne.mockResolvedValue(booking({ status: BookingStatus.PAID, paidAt: new Date(), refundAccount: 'BCA 123' }));
      repo(Payment).findOne.mockResolvedValue({ orderId: 'o1', status: PaymentStatus.SETTLEMENT, paidAt: new Date() });

      const view = await service.findMine('u1', 'b1');

      expect(view.bookingCode).toBe('TRZ-20261220-ABC234');
      expect(view.payment?.status).toBe('PAID');
      expect(JSON.stringify(view)).not.toContain('BCA 123');
    });
  });

  // ===================== PEMBATALAN =====================
  describe('cancel', () => {
    let booking: Record<string, unknown>;
    beforeEach(() => {
      booking = {
        id: 'b1', userId: 'u1', tripId: 't1', status: BookingStatus.PAID, participantCount: 2, totalAmount: 1700000,
        expiresAt: new Date(Date.now() - 3600_000), refundStatus: 'NONE',
      };
      repo(Booking).findOne.mockResolvedValue(booking);
      trip.departureDate = addDaysWib(20);
      repo(Trip).findOneBy.mockResolvedValue(trip);
      repo(Bureau).findOneBy.mockResolvedValue({ userId: 'biro-user' });
      vi.spyOn(service, 'findMine').mockResolvedValue({} as never);
    });

    it('lunas dan masih sebelum H-7: refund 50% PENDING, rekening wajib, Biro diberi tahu', async () => {
      await service.cancel('u1', 'b1', { refundAccount: 'BCA 1234567890 a.n. Rani', reason: 'Sakit' });

      expect(booking).toMatchObject({
        status: BookingStatus.CANCELLED, refundAmount: 850000, refundStatus: 'PENDING', refundAccount: 'BCA 1234567890 a.n. Rani',
      });
      expect(logs.record).toHaveBeenCalledWith(manager, expect.objectContaining({ fromStatus: BookingStatus.PAID, toStatus: BookingStatus.CANCELLED }));
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'biro-user', type: 'BOOKING_CANCELLED' }),
        manager,
      );
    });

    it('lunas tanpa rekening refund -> 400 pada kolom refundAccount, status tidak berubah', async () => {
      await expect(service.cancel('u1', 'b1', {})).rejects.toMatchObject({ status: 400 });
      expect(booking.status).toBe(BookingStatus.PAID);
    });

    it('lewat H-7 -> 409 CANCELLATION_PAST_DEADLINE (TC-11)', async () => {
      trip.departureDate = addDaysWib(6);
      repo(Trip).findOneBy.mockResolvedValue(trip);

      const error = await errorOf(service.cancel('u1', 'b1', { refundAccount: 'BCA 1' }));

      expect(error.status).toBe(409);
      expect(error.getResponse()).toMatchObject({ errorCode: 'CANCELLATION_PAST_DEADLINE' });
      expect(booking.status).toBe(BookingStatus.PAID);
    });

    it('ada peserta yang sudah check-in -> 409 ALREADY_CHECKED_IN', async () => {
      repo(BookingPassenger).countBy.mockResolvedValue(1);

      const error = await errorOf(service.cancel('u1', 'b1', { refundAccount: 'BCA 1' }));

      expect(error.getResponse()).toMatchObject({ errorCode: 'ALREADY_CHECKED_IN' });
    });

    it('belum bayar: batal tanpa refund, tagihan ditutup dan Midtrans diminta membatalkan SETELAH commit', async () => {
      booking.status = BookingStatus.PENDING_PAYMENT;
      booking.expiresAt = new Date(Date.now() + 3600_000);
      repo(Payment).findBy.mockResolvedValue([{ orderId: 'TRZ-X-P1' }]);

      await service.cancel('u1', 'b1', {});

      expect(booking.status).toBe(BookingStatus.CANCELLED);
      expect(booking.refundStatus).toBe('NONE');
      expect(repo(Payment).update).toHaveBeenCalledWith(expect.anything(), { status: PaymentStatus.EXPIRED });
      expect(gateway.cancelTransaction).toHaveBeenCalledWith('TRZ-X-P1');
      expect(notifications.create).not.toHaveBeenCalled(); // Biro tidak perlu diberi tahu
    });

    it('pesanan orang lain -> 404', async () => {
      repo(Booking).findOne.mockResolvedValue(null);
      await expect(service.cancel('u-lain', 'b1', {})).rejects.toMatchObject({ status: 404 });
    });

    it('sudah dibatalkan/hangus -> 409 BOOKING_STATUS_INVALID', async () => {
      booking.status = BookingStatus.CANCELLED;

      const error = await errorOf(service.cancel('u1', 'b1', {}));

      expect(error.getResponse()).toMatchObject({ errorCode: 'BOOKING_STATUS_INVALID' });
    });

    it('cancelPreview: menampilkan nominal refund tanpa mengubah apa pun', async () => {
      repo(Booking).findOneBy.mockResolvedValue(booking);

      const preview = await service.cancelPreview('u1', 'b1');

      expect(preview).toMatchObject({ canCancel: true, refundPercent: 50, refundAmount: 850000, requiresRefundAccount: true });
      expect(booking.status).toBe(BookingStatus.PAID);
    });
  });
});
