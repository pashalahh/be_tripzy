import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { HealthService } from './health.service.js';

describe('HealthService', () => {
  let service: HealthService;
  const dataSource = { query: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [HealthService, { provide: DataSource, useValue: dataSource }],
    }).compile();

    service = module.get<HealthService>(HealthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('database hidup -> status ok', async () => {
    dataSource.query.mockResolvedValue([{ '?column?': 1 }]);

    const result = await service.check();

    expect(dataSource.query).toHaveBeenCalledWith('SELECT 1');
    expect(result.status).toBe('ok');
    expect(result.checks.database.status).toBe('up');
    expect(result.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('database mati -> 503 tanpa membocorkan detail error', async () => {
    dataSource.query.mockRejectedValue(new Error('password authentication failed for tripzy'));

    await expect(service.check()).rejects.toMatchObject({ status: 503 });
    await service.check().catch((error) => {
      expect(JSON.stringify(error.getResponse())).not.toContain('password authentication');
    });
  });
});
