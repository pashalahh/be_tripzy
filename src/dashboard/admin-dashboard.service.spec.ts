import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminDashboardService } from './admin-dashboard.service.js';

describe('AdminDashboardService', () => {
  let service: AdminDashboardService;
  let queryMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    queryMock = vi.fn();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminDashboardService,
        { provide: DataSource, useValue: { query: queryMock } },
      ],
    }).compile();

    service = module.get(AdminDashboardService);
    service.clearCache();
  });

  // Memastikan service berhasil diinisialisasi oleh DI NestJS
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Memastikan seluruh angka ringkasan dipetakan benar dan status yang kosong diisi 0
  it('merangkum angka dan mengisi nol untuk kelompok yang kosong', async () => {
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM users')) return [{ k: 'WISATAWAN', c: 12 }, { k: 'ADMIN', c: 1 }];
      if (sql.includes('FROM bureaus')) return [{ k: 'VERIFIED', c: 3 }];
      if (sql.includes('FROM trips')) return [{ k: 'PUBLISHED', c: 5 }];
      if (sql.includes('FROM bookings') && sql.includes('GROUP BY status')) {
        return [{ k: 'PAID', c: 2 }, { k: 'CANCELLED', c: 1 }];
      }
      if (sql.includes('paid_amount')) {
        return [{
          paid_amount: '3400000',
          paid_participants: 4,
          pending_refund_count: 1,
          pending_refund_amount: '500000',
          refund_auto_queue: 1,
          refund_needs_manual: 0,
          refund_refunded: 2,
        }];
      }
      if (sql.includes('FROM ratings')) {
        return [{ total: 10, average: '4.75', hidden: 1, low_visible: 0, unreplied: 2 }];
      }
      if (sql.includes('FROM trip_requests')) return [{ k: 'OPEN', c: 4 }];
      if (sql.includes('FROM trip_offers')) return [{ k: 'SUBMITTED', c: 6 }];
      if (sql.includes('FROM notification_deliveries')) return [{ k: 'SENT', c: 20 }, { k: 'FAILED', c: 1 }];
      return [];
    });

    const result = await service.summary(true);

    expect(result.users).toMatchObject({ WISATAWAN: 12, ADMIN: 1, BIRO: 0 });
    expect(result.bureaus).toMatchObject({ VERIFIED: 3, PENDING: 0, REJECTED: 0 });
    expect(result.trips.PUBLISHED).toBe(5);
    expect(result.trips.DRAFT).toBe(0);
    expect(result.bookings).toMatchObject({ PAID: 2, CANCELLED: 1, PENDING_PAYMENT: 0, EXPIRED: 0 });
    expect(result.revenue).toEqual({ paidBookingsAmount: 3400000, paidParticipants: 4 });
    expect(result.refunds).toEqual({ pendingCount: 1, pendingAmount: 500000 });
    expect(result.refundAutomation).toEqual({ autoQueue: 1, needsManual: 0, refunded: 2 });
    expect(result.ratings).toEqual({ total: 10, average: 4.75, hidden: 1, lowScoreVisible: 0, awaitingReply: 2 });
    expect(result.notificationDeliveries).toEqual({ PENDING: 0, SENT: 20, FAILED: 1, SKIPPED: 0 });
  });

  // Memastikan kegagalan salah satu query tambahan tidak merusak ringkasan utama
  it('tetap mengembalikan ringkasan utama walau salah satu query tambahan gagal', async () => {
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM ratings')) throw new Error('ratings timeout');
      if (sql.includes('paid_amount')) {
        return [{
          paid_amount: '1000000',
          paid_participants: 2,
          pending_refund_count: 0,
          pending_refund_amount: '0',
          refund_auto_queue: 0,
          refund_needs_manual: 0,
          refund_refunded: 0,
        }];
      }
      return [];
    });

    const result = await service.summary(true);

    expect(result.revenue).toEqual({ paidBookingsAmount: 1000000, paidParticipants: 2 });
    expect(result.ratings).toEqual({ total: 0, average: 0, hidden: 0, lowScoreVisible: 0, awaitingReply: 0 });
  });
});