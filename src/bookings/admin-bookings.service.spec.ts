import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { AdminBookingsService } from './admin-bookings.service.js';
import { BookingLogsService } from './booking-logs.service.js';
import { Booking } from './entities/booking.entity.js';
import { BookingLog } from './entities/booking-log.entity.js';
import { Payment } from './entities/payment.entity.js';
import { BookingStatus, PaymentStatus, RefundStatus } from './enums/booking.enums.js';
import { NotificationsService } from '../notifications/notifications.service.js';

describe('AdminBookingsService', () => {
  let service: AdminBookingsService;
  let booking: Record<string, unknown>;

  const qb = {
    withDeleted: vi.fn().mockReturnThis(), 
    innerJoinAndSelect: vi.fn().mockReturnThis(),
    leftJoinAndSelect: vi.fn().mockReturnThis(), 
    where: vi.fn().mockReturnThis(), 
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(), 
    skip: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getManyAndCount: vi.fn(),
    getOne: vi.fn(() => bookingRepo.findOne()), //meneruskan ke bookingRepo.findOne agar test lama langsung cocok
  };
  const bookingRepo = { createQueryBuilder: vi.fn(() => qb), findOne: vi.fn(), save: vi.fn(async (x) => x) };
  const paymentRepo = { find: vi.fn(), update: vi.fn() };
  const logRepo = { find: vi.fn() };
  const manager = { getRepository: vi.fn((e: unknown) => (e === Payment ? paymentRepo : bookingRepo)) };
  const dataSource = { transaction: vi.fn((cb: (m: unknown) => unknown) => cb(manager)) };
  const logs = { record: vi.fn() };
  const notifications = { create: vi.fn() };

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
    bookingRepo.createQueryBuilder.mockReturnValue(qb);
    booking = {
      id: 'b1', userId: 'u1', status: BookingStatus.CANCELLED, refundStatus: RefundStatus.PENDING, refundAmount: 850000,
      refundAccount: 'BCA 123', bookingCode: 'TRZ-1', participantCount: 2, totalAmount: 1700000,
      user: { id: 'u1', name: 'Rani', email: 'rani@email.com', phone: '08123' }, trip: { id: 't1', title: 'Bromo', departureDate: '2026-12-20' },
      passengers: [], pickupPoint: null,
    };
    bookingRepo.findOne.mockResolvedValue(booking);
    paymentRepo.find.mockResolvedValue([]);
    logRepo.find.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminBookingsService,
        { provide: getRepositoryToken(Booking), useValue: bookingRepo },
        { provide: getRepositoryToken(Payment), useValue: paymentRepo },
        { provide: getRepositoryToken(BookingLog), useValue: logRepo },
        { provide: DataSource, useValue: dataSource },
        { provide: BookingLogsService, useValue: logs },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    service = module.get(AdminBookingsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('findAll: filter refund PENDING + pencarian, hasil berpaginasi', async () => {
    qb.getManyAndCount.mockResolvedValue([[booking], 1]);

    const result = await service.findAll({ page: 1, limit: 10, refundStatus: RefundStatus.PENDING, search: 'rani' });

    expect(qb.andWhere).toHaveBeenCalledTimes(2);
    expect(qb.orderBy).toHaveBeenCalledWith('b.createdAt', 'ASC'); // refund tertua dulu
    expect(result.items[0]).toMatchObject({ bookingCode: 'TRZ-1', user: { name: 'Rani' } });
    expect(result.meta.totalItems).toBe(1);
  });

  it('findOne: memuat rekening refund (hanya Admin), pembayaran, dan riwayat', async () => {
    const detail = await service.findOne('b1');

    expect(detail.refund.account).toBe('BCA 123');
    expect(detail).toHaveProperty('payments');
    expect(detail).toHaveProperty('history');
  });

  it('findOne: tidak ada -> 404', async () => {
    bookingRepo.findOne.mockResolvedValue(null);
    expect((await errorOf(service.findOne('x'))).status).toBe(404);
  });

  describe('markRefunded', () => {
    it('refund PENDING -> REFUNDED, pembayaran ditandai REFUNDED, log oleh Admin, notifikasi ke Wisatawan', async () => {
      await service.markRefunded('b1', 'admin-1', { note: 'Transfer BCA ref 8812' });

      expect(booking.refundStatus).toBe(RefundStatus.REFUNDED);
      expect(paymentRepo.update).toHaveBeenCalledWith(
        { bookingId: 'b1', status: PaymentStatus.SETTLEMENT },
        { status: PaymentStatus.REFUNDED },
      );
      expect(logs.record).toHaveBeenCalledWith(manager, expect.objectContaining({ actorId: 'admin-1', note: expect.stringContaining('8812') }));
      expect(notifications.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'u1', type: 'REFUND_UPDATE' }),
        manager,
      );
    });

    it('ditandai dua kali -> 409 (tidak ada notifikasi ganda)', async () => {
      booking.refundStatus = RefundStatus.REFUNDED;

      expect((await errorOf(service.markRefunded('b1', 'admin-1', { note: 'x' }))).status).toBe(409);
      expect(notifications.create).not.toHaveBeenCalled();
    });

    it('pesanan tanpa refund menunggu -> 409; pesanan tidak ada -> 404', async () => {
      booking.refundStatus = RefundStatus.NONE;
      expect((await errorOf(service.markRefunded('b1', 'admin-1', { note: 'x' }))).status).toBe(409);

      bookingRepo.findOne.mockResolvedValue(null);
      expect((await errorOf(service.markRefunded('x', 'admin-1', { note: 'x' }))).status).toBe(404);
    });

    it('pesanan dikunci (FOR UPDATE) saat refund ditandai', async () => {
      await service.markRefunded('b1', 'admin-1', { note: 'ok' });

      expect(bookingRepo.findOne).toHaveBeenCalledWith(expect.objectContaining({ lock: { mode: 'pessimistic_write' } }));
    });
  });
});
