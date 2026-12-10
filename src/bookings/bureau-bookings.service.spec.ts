import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { BureauBookingsService } from './bureau-bookings.service.js';
import { Booking } from './entities/booking.entity.js';
import { BookingPassenger } from './entities/booking-passenger.entity.js';
import { BookingStatus } from './enums/booking.enums.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { BureausService } from '../bureaus/bureaus.service.js';

describe('BureauBookingsService', () => {
  let service: BureauBookingsService;

  const qb = {
    innerJoinAndSelect: vi.fn().mockReturnThis(),
    leftJoinAndSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    getManyAndCount: vi.fn(),
    getCount: vi.fn(),
  };
  const passengerRepository = { createQueryBuilder: vi.fn(() => qb), findOneBy: vi.fn(), save: vi.fn(async (x) => x) };
  const tripRepository = { findOneBy: vi.fn() };
  const bookingRepo = { findOne: vi.fn() };
  const manager = {
    getRepository: vi.fn((e: unknown) => (e === Booking ? bookingRepo : passengerRepository)),
  };
  const dataSource = { transaction: vi.fn((cb: (m: unknown) => unknown) => cb(manager)) };
  const bureausService = { findByUserId: vi.fn() };

  const errorOf = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error as { status: number; getResponse: () => Record<string, string> };
    }
    throw new Error('Seharusnya melempar error, tetapi berhasil');
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    passengerRepository.createQueryBuilder.mockReturnValue(qb);
    bureausService.findByUserId.mockResolvedValue({ id: 'bureau-A' });
    tripRepository.findOneBy.mockResolvedValue({ id: 't1', bureauId: 'bureau-A' });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BureauBookingsService,
        { provide: getRepositoryToken(BookingPassenger), useValue: passengerRepository },
        { provide: getRepositoryToken(Trip), useValue: tripRepository },
        { provide: BureausService, useValue: bureausService },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();
    service = module.get(BureauBookingsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('listPassengers', () => {
    it('hanya dari pesanan PAID milik trip ini, lengkap dengan ringkasan hadir', async () => {
      qb.getManyAndCount.mockResolvedValue([
        [{ id: 'p1', fullName: 'Rani', phone: null, isCheckedIn: false, checkedInAt: null, booking: { bookingCode: 'TRZ-1', pickupPoint: { name: 'Stasiun' } } }],
        1,
      ]);
      qb.getCount.mockResolvedValueOnce(10).mockResolvedValueOnce(4);

      const result = await service.listPassengers('user-biro', 't1', { page: 1, limit: 50, search: 'TRZ' });

      expect(qb.where).toHaveBeenCalledWith('b.tripId = :tripId', { tripId: 't1' });
      expect(qb.andWhere).toHaveBeenCalledWith('b.status = :paid', { paid: BookingStatus.PAID });
      expect(result.items[0]).toMatchObject({ passengerId: 'p1', bookingCode: 'TRZ-1', pickupPoint: 'Stasiun' });
      expect(result.summary).toEqual({ totalPassengers: 10, checkedIn: 4, notYetCheckedIn: 6 });
    });

    it('trip Biro lain -> 403 (TC-14)', async () => {
      tripRepository.findOneBy.mockResolvedValue({ id: 't1', bureauId: 'bureau-B' });

      expect((await errorOf(service.listPassengers('user-biro', 't1', { page: 1, limit: 50 }))).status).toBe(403);
    });

    it('trip tidak ada -> 404; akun tanpa profil Biro -> 404', async () => {
      tripRepository.findOneBy.mockResolvedValue(null);
      expect((await errorOf(service.listPassengers('user-biro', 't1', { page: 1, limit: 50 }))).status).toBe(404);

      bureausService.findByUserId.mockResolvedValue(null);
      expect((await errorOf(service.listPassengers('user-biro', 't1', { page: 1, limit: 50 }))).status).toBe(404);
    });
  });

  describe('checkIn', () => {
    let passenger: Record<string, unknown>;
    beforeEach(() => {
      passenger = { id: 'p1', bookingId: 'b1', fullName: 'Rani', isCheckedIn: false, checkedInAt: null };
      passengerRepository.findOneBy.mockResolvedValue(passenger);
      bookingRepo.findOne.mockResolvedValue({ id: 'b1', tripId: 't1', status: BookingStatus.PAID });
    });

    it('mencentang kehadiran dan mencatat waktunya; pesanan dikunci selama proses', async () => {
      const result = await service.checkIn('user-biro', 't1', 'p1', { checkedIn: true });

      expect(bookingRepo.findOne).toHaveBeenCalledWith({ where: { id: 'b1' }, lock: { mode: 'pessimistic_write' } });
      expect(passenger.isCheckedIn).toBe(true);
      expect(passenger.checkedInAt).toBeInstanceOf(Date);
      expect(result.passenger.isCheckedIn).toBe(true);
    });

    it('membatalkan centang mengosongkan waktu (sesuai aturan database)', async () => {
      passenger.isCheckedIn = true;
      passenger.checkedInAt = new Date();

      await service.checkIn('user-biro', 't1', 'p1', { checkedIn: false });

      expect(passenger.isCheckedIn).toBe(false);
      expect(passenger.checkedInAt).toBeNull();
    });

    it('Biro B mencentang peserta trip Biro A -> 403 (TC-14)', async () => {
      tripRepository.findOneBy.mockResolvedValue({ id: 't1', bureauId: 'bureau-A' });
      bureausService.findByUserId.mockResolvedValue({ id: 'bureau-B' });

      expect((await errorOf(service.checkIn('user-b', 't1', 'p1', { checkedIn: true }))).status).toBe(403);
      expect(passenger.isCheckedIn).toBe(false);
    });

    it('peserta dari trip lain -> 404', async () => {
      bookingRepo.findOne.mockResolvedValue({ id: 'b1', tripId: 'trip-lain', status: BookingStatus.PAID });

      expect((await errorOf(service.checkIn('user-biro', 't1', 'p1', { checkedIn: true }))).status).toBe(404);
    });

    it('pesanan belum lunas atau sudah dibatalkan -> 409', async () => {
      for (const status of [BookingStatus.PENDING_PAYMENT, BookingStatus.CANCELLED, BookingStatus.EXPIRED]) {
        bookingRepo.findOne.mockResolvedValue({ id: 'b1', tripId: 't1', status });
        expect((await errorOf(service.checkIn('user-biro', 't1', 'p1', { checkedIn: true }))).status).toBe(409);
      }
    });

    it('peserta tidak ada -> 404', async () => {
      passengerRepository.findOneBy.mockResolvedValue(null);

      expect((await errorOf(service.checkIn('user-biro', 't1', 'p1', { checkedIn: true }))).status).toBe(404);
    });
  });
});
