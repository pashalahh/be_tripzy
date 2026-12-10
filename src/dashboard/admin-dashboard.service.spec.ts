import { vi } from 'vitest';
import { AdminDashboardService } from './admin-dashboard.service.js';

describe('AdminDashboardService', () => {
  const query = vi.fn();
  const service = new AdminDashboardService({ query } as never);

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('merangkum angka dan mengisi nol untuk kelompok yang kosong', async () => {
    query
      .mockResolvedValueOnce([{ k: 'WISATAWAN', c: 5 }, { k: 'BIRO', c: 2 }])
      .mockResolvedValueOnce([{ k: 'PENDING', c: 1 }])
      .mockResolvedValueOnce([{ k: 'PUBLISHED', c: 3 }])
      .mockResolvedValueOnce([{ k: 'PAID', c: 4 }])
      .mockResolvedValueOnce([{ total: '3400000.00', participants: 4 }])
      .mockResolvedValueOnce([{ pending_count: 2, pending_amount: '1275000.00' }]);

    const result = await service.summary();

    expect(result.users).toEqual({ WISATAWAN: 5, BIRO: 2, ADMIN: 0 });
    expect(result.bureaus.PENDING).toBe(1);
    expect(result.bureaus.VERIFIED).toBe(0);
    expect(result.trips.PUBLISHED).toBe(3);
    expect(result.bookings).toMatchObject({ PAID: 4, EXPIRED: 0 });
    expect(result.revenue).toEqual({ paidBookingsAmount: 3400000, paidParticipants: 4 });
    expect(result.refunds).toEqual({ pendingCount: 2, pendingAmount: 1275000 });
  });
});
