import { vi } from 'vitest';
import { cancelBookingsOfCancelledTrip } from './trip-cancellation.js';
import { Booking } from './entities/booking.entity.js';
import { BookingLog } from './entities/booking-log.entity.js';
import { Payment } from './entities/payment.entity.js';
import { BookingStatus, RefundStatus } from './enums/booking.enums.js';

describe('cancelBookingsOfCancelledTrip', () => {
  const repos = new Map<unknown, Record<string, ReturnType<typeof vi.fn>>>();
  const repo = (entity: unknown) => {
    if (!repos.has(entity)) {
      repos.set(entity, { find: vi.fn(), save: vi.fn(async (x) => x), create: vi.fn((x) => x), update: vi.fn() });
    }
    return repos.get(entity)!;
  };
  const manager = { getRepository: vi.fn((entity: unknown) => repo(entity)) };
  const notifications = { create: vi.fn() };

  beforeEach(() => {
    repos.clear();
    vi.clearAllMocks();
  });

  it('tidak ada pesanan -> tidak melakukan apa pun', async () => {
    repo(Booking).find.mockResolvedValue([]);

    const result = await cancelBookingsOfCancelledTrip(manager as never, { id: 't1', title: 'Bromo' }, notifications as never);

    expect(result).toEqual({ cancelled: 0, refundsPending: 0 });
    expect(notifications.create).not.toHaveBeenCalled();
  });

  it('pesanan lunas -> refund 100% PENDING dengan log dan notifikasi', async () => {
    const paid = { id: 'b1', userId: 'u1', status: BookingStatus.PAID, totalAmount: 850000, refundStatus: RefundStatus.NONE };
    repo(Booking).find.mockResolvedValue([paid]);

    const result = await cancelBookingsOfCancelledTrip(manager as never, { id: 't1', title: 'Bromo' }, notifications as never);

    expect(paid).toMatchObject({ status: 'CANCELLED', refundAmount: 850000, refundStatus: 'PENDING' });
    expect(result).toEqual({ cancelled: 1, refundsPending: 1 });
    expect(repo(BookingLog).save).toHaveBeenCalledWith(
      expect.objectContaining({ bookingId: 'b1', fromStatus: 'PAID', toStatus: 'CANCELLED' }),
    );
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', type: 'BOOKING_CANCELLED' }),
      manager,
    );
  });

  it('pesanan belum bayar -> dibatalkan tanpa refund; tagihan menggantung ditutup', async () => {
    const waiting = { id: 'b2', userId: 'u2', status: BookingStatus.PENDING_PAYMENT, totalAmount: 850000, refundStatus: RefundStatus.NONE };
    repo(Booking).find.mockResolvedValue([waiting]);

    const result = await cancelBookingsOfCancelledTrip(manager as never, { id: 't1', title: 'Bromo' }, notifications as never);

    expect(waiting.refundStatus).toBe('NONE');
    expect(result.refundsPending).toBe(0);
    expect(repo(Payment).update).toHaveBeenCalledWith(expect.anything(), { status: 'EXPIRED' });
  });
});
