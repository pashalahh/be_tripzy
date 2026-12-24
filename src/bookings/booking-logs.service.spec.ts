import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { BookingLogsService } from './booking-logs.service.js';
import { BookingLog } from './entities/booking-log.entity.js';
import { BookingStatus } from './enums/booking.enums.js';

describe('BookingLogsService', () => {
  let service: BookingLogsService;
  const qb = {
    leftJoinAndSelect: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getManyAndCount: vi.fn(),
  };
  const logRepo = { create: vi.fn((x) => x), save: vi.fn(), createQueryBuilder: vi.fn(() => qb) };

  beforeEach(async () => {
    vi.clearAllMocks();
    logRepo.createQueryBuilder.mockReturnValue(qb);

    const module: TestingModule = await Test.createTestingModule({
      providers: [BookingLogsService, { provide: getRepositoryToken(BookingLog), useValue: logRepo }],
    }).compile();
    service = module.get(BookingLogsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('record memakai repository transaksi jika manager diberikan (log ikut commit/rollback bersama status)', async () => {
    const txRepo = { create: vi.fn((x) => x), save: vi.fn() };

    await service.record({ getRepository: () => txRepo } as never, { bookingId: 'b1', toStatus: BookingStatus.PAID });

    expect(txRepo.save).toHaveBeenCalled();
    expect(logRepo.save).not.toHaveBeenCalled();
  });

  it('record: catatan dipotong 255 karakter dan aktor kosong = sistem', async () => {
    await service.record(null, { bookingId: 'b1', toStatus: BookingStatus.EXPIRED, note: 'x'.repeat(400) });

    const saved = logRepo.save.mock.calls[0][0];
    expect(saved.note).toHaveLength(255);
    expect(saved.actorId).toBeNull();
    expect(saved.fromStatus).toBeNull();
  });

  it('findAll: filter dan paginasi; kode booking ikut ditampilkan', async () => {
    qb.getManyAndCount.mockResolvedValue([[{ id: 'l1', bookingId: 'b1', booking: { bookingCode: 'TRZ-1' }, toStatus: 'PAID', createdAt: new Date() }], 1]);

    const result = await service.findAll({ page: 1, limit: 10, toStatus: BookingStatus.PAID, dateFrom: '2026-12-01' });

    expect(qb.andWhere).toHaveBeenCalledTimes(2);
    expect(result.items[0].bookingCode).toBe('TRZ-1');
  });
});
