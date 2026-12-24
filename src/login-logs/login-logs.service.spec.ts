import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginLogsService } from './login-logs.service.js';
import { LoginLog } from './entities/login-log.entity.js';
import { LoginFailReason } from './enums/login-fail-reason.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';

describe('LoginLogsService', () => {
  let service: LoginLogsService;
  let qb: {
    where: ReturnType<typeof vi.fn>;
    andWhere: ReturnType<typeof vi.fn>;
    orderBy: ReturnType<typeof vi.fn>;
    addOrderBy: ReturnType<typeof vi.fn>;
    skip: ReturnType<typeof vi.fn>;
    take: ReturnType<typeof vi.fn>;
    getCount: ReturnType<typeof vi.fn>;
    getManyAndCount: ReturnType<typeof vi.fn>;
  };
  let repository: {
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    createQueryBuilder: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    qb = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      addOrderBy: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getCount: vi.fn().mockResolvedValue(0),
      getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
    };

    repository = {
      create: vi.fn((data) => data),
      save: vi.fn(async (data) => data),
      findOne: vi.fn().mockResolvedValue(null),
      createQueryBuilder: vi.fn(() => qb),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LoginLogsService,
        { provide: getRepositoryToken(LoginLog), useValue: repository },
      ],
    }).compile();

    service = module.get(LoginLogsService);
  });

  // Memastikan service berhasil diinisialisasi
  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Memastikan percobaan login tersimpan dengan email ternormalisasi dan userAgent dipotong aman (maks 255)
  it('record menyimpan catatan login', async () => {
    const longUa = 'A'.repeat(400);

    await service.record({
      email: '  Rani@Email.COM ',
      success: false,
      reason: LoginFailReason.WRONG_PASSWORD,
      ipAddress: '127.0.0.1',
      userAgent: longUa,
    });

    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'rani@email.com',
        success: false,
        reason: LoginFailReason.WRONG_PASSWORD,
        ipAddress: '127.0.0.1',
        userAgent: 'A'.repeat(255),
      }),
    );
  });

  // Memastikan error DB saat menulis log tidak menggagalkan proses login
  it('record TIDAK melempar error jika database gagal (login tidak boleh ikut gagal)', async () => {
    repository.save.mockRejectedValueOnce(new Error('db down'));

    await expect(
      service.record({ email: 'rani@email.com', success: true }),
    ).resolves.toBeUndefined();
  });

  // Memastikan jumlah gagal dihitung memakai QueryBuilder + IS DISTINCT FROM agar reason NULL ikut terhitung
  it('countRecentFailures mengembalikan jumlah gagal', async () => {
    repository.findOne.mockResolvedValueOnce(null);
    qb.getCount.mockResolvedValueOnce(3);

    const count = await service.countRecentFailures('Rani@Email.com', 15);

    expect(count).toBe(3);
    expect(qb.where).toHaveBeenCalledWith('log.email = :email', { email: 'rani@email.com' });
    expect(qb.andWhere).toHaveBeenCalledWith('log.reason IS DISTINCT FROM :locked', {
      locked: LoginFailReason.LOCKED,
    });
  });

  // Memastikan findAll menerapkan seluruh filter, tie-breaker id DESC, dan mengembalikan paginasi
  it('findAll memakai filter dan mengembalikan data berpaginasi', async () => {
    qb.getManyAndCount.mockResolvedValueOnce([[{ id: 'log-1', email: 'rani@email.com' }], 1]);

    const res = await service.findAll({
      page: 1,
      limit: 20,
      search: 'rani',
      success: false,
      dateFrom: '2026-12-01',
      dateTo: '2026-12-23',
    });

    expect(qb.orderBy).toHaveBeenCalledWith('log.createdAt', 'DESC');
    expect(qb.addOrderBy).toHaveBeenCalledWith('log.id', 'DESC');
    expect(qb.andWhere).toHaveBeenCalledTimes(4);
    expect(res.items).toHaveLength(1);
    expect(res.meta.totalItems).toBe(1);
  });

  // Memastikan rentang tanggal terbalik (dateFrom > dateTo) ditolak dengan 400
  it('findAll menolak jika dateFrom setelah dateTo', async () => {
    await expect(
      service.findAll({ page: 1, limit: 20, dateFrom: '2026-12-25', dateTo: '2026-12-01' }),
    ).rejects.toThrow(AppException);
  });
});