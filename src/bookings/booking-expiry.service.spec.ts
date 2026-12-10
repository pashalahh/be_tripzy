import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { BookingExpiryService } from './booking-expiry.service.js';
import { BookingLogsService } from './booking-logs.service.js';
import { Booking } from './entities/booking.entity.js';
import { Payment } from './entities/payment.entity.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';

describe('BookingExpiryService', () => {
  let service: BookingExpiryService;
  const query = vi.fn();
  const bookingRepo = { findBy: vi.fn(), update: vi.fn() };
  const paymentRepo = { update: vi.fn() };
  const tripRepo = { findBy: vi.fn() };
  const manager = {
    query,
    getRepository: vi.fn((e: unknown) => (e === Booking ? bookingRepo : e === Payment ? paymentRepo : e === Trip ? tripRepo : {})),
  };
  const dataSource = { transaction: vi.fn((cb: (m: unknown) => unknown) => cb(manager)) };
  const logs = { record: vi.fn() };
  const notifications = { create: vi.fn() };
  const env: Record<string, string | undefined> = {};

  beforeEach(async () => {
    vi.clearAllMocks();
    delete env.SCHEDULER_ENABLED;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookingExpiryService,
        { provide: DataSource, useValue: dataSource },
        { provide: BookingLogsService, useValue: logs },
        { provide: NotificationsService, useValue: notifications },
        { provide: ConfigService, useValue: { get: (k: string) => env[k] } },
      ],
    }).compile();
    service = module.get(BookingExpiryService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('tidak ada pesanan yang lewat batas -> 0, tidak ada perubahan', async () => {
    query.mockResolvedValue([]);

    await expect(service.expireDueBookings()).resolves.toBe(0);
    expect(bookingRepo.update).not.toHaveBeenCalled();
  });

  it('memakai FOR UPDATE SKIP LOCKED agar tidak "membalap" pembayaran yang sedang diproses', async () => {
    query.mockResolvedValue([]);

    await service.expireDueBookings();

    const sql = String(query.mock.calls[0][0]);
    expect(sql).toContain("status = 'PENDING_PAYMENT'");
    expect(sql).toContain('expires_at <= NOW()');
    expect(sql).toContain('FOR UPDATE SKIP LOCKED');
  });

  it('pesanan yang lewat batas -> EXPIRED, tagihan ditutup, log sistem, notifikasi ke Wisatawan (TC-10)', async () => {
    query.mockResolvedValue([{ id: 'b1' }, { id: 'b2' }]);
    bookingRepo.findBy.mockResolvedValue([
      { id: 'b1', userId: 'u1', tripId: 't1' },
      { id: 'b2', userId: 'u2', tripId: 't1' },
    ]);
    tripRepo.findBy.mockResolvedValue([{ id: 't1', title: 'Bromo Sunrise' }]);

    const count = await service.expireDueBookings();

    expect(count).toBe(2);
    expect(bookingRepo.update).toHaveBeenCalledWith(expect.anything(), { status: 'EXPIRED' });
    expect(paymentRepo.update).toHaveBeenCalledWith(expect.anything(), { status: 'EXPIRED' });
    expect(logs.record).toHaveBeenCalledTimes(2);
    expect(logs.record).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ fromStatus: 'PENDING_PAYMENT', toStatus: 'EXPIRED', note: expect.stringContaining('Batas waktu') }),
    );
    expect(logs.record.mock.calls[0][1].actorId).toBeUndefined(); // tindakan sistem
    expect(notifications.create).toHaveBeenCalledTimes(2);
    expect(notifications.create.mock.calls[0][0]).toMatchObject({ userId: 'u1', type: 'BOOKING_EXPIRED' });
    expect(notifications.create.mock.calls[0][0].body).toContain('Bromo Sunrise');
  });

  it('handleCron: SCHEDULER_ENABLED=false -> tidak menjalankan apa pun', async () => {
    env.SCHEDULER_ENABLED = 'false';

    await service.handleCron();

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('handleCron: error tidak membuat aplikasi mati (hanya masuk log)', async () => {
    dataSource.transaction.mockRejectedValueOnce(new Error('db down'));

    await expect(service.handleCron()).resolves.toBeUndefined();
  });
});
