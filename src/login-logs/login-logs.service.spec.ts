import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { LoginLogsService } from './login-logs.service.js';
import { LoginLog } from './entities/login-log.entity.js';

describe('LoginLogsService', () => {
  let service: LoginLogsService;

  // Query builder palsu: semua method mengembalikan dirinya sendiri (chaining)
  const queryBuilder = {
    orderBy: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getManyAndCount: vi.fn(),
  };

  const loginLogRepository = {
    create: vi.fn((data) => data),
    save: vi.fn(),
    findOne: vi.fn(),
    count: vi.fn(),
    createQueryBuilder: vi.fn(() => queryBuilder),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    loginLogRepository.createQueryBuilder.mockReturnValue(queryBuilder);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LoginLogsService,
        { provide: getRepositoryToken(LoginLog), useValue: loginLogRepository },
      ],
    }).compile();

    service = module.get<LoginLogsService>(LoginLogsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('record menyimpan catatan login', async () => {
    await service.record({ email: 'rani@email.com', success: false, reason: 'Password salah' });

    expect(loginLogRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'rani@email.com', success: false }),
    );
  });

  it('record TIDAK melempar error jika database gagal (login tidak boleh ikut gagal)', async () => {
    loginLogRepository.save.mockRejectedValue(new Error('db down'));

    await expect(
      service.record({ email: 'rani@email.com', success: true }),
    ).resolves.toBeUndefined();
  });

  it('countRecentFailures mengembalikan jumlah gagal', async () => {
    loginLogRepository.findOne.mockResolvedValue(null);
    loginLogRepository.count.mockResolvedValue(4);

    expect(await service.countRecentFailures('rani@email.com', 15)).toBe(4);
  });

  it('findAll memakai filter dan mengembalikan data berpaginasi', async () => {
    queryBuilder.getManyAndCount.mockResolvedValue([[{ id: '1' }], 21]);

    const result = await service.findAll({
      page: 2,
      limit: 10,
      search: 'rani',
      success: false,
    });

    expect(queryBuilder.andWhere).toHaveBeenCalledTimes(2);
    expect(result.meta.totalPages).toBe(3);
    expect(result.items).toHaveLength(1);
  });
});
