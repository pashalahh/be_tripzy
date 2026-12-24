import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { DestinationsService } from './destinations.service.js';
import { Destination } from './entities/destination.entity.js';
import { AppException } from '../common/exceptions/app.exception.js';

describe('DestinationsService', () => {
  let service: DestinationsService;

  const destinationRepository = {
    find: vi.fn(),
    findOne: vi.fn(),
    findOneBy: vi.fn(),
    create: vi.fn(),
    save: vi.fn(),
    merge: vi.fn(),
    softDelete: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DestinationsService,
        { provide: getRepositoryToken(Destination), useValue: destinationRepository },
      ],
    }).compile();

    service = module.get<DestinationsService>(DestinationsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('findOne melempar AppException jika tidak ada', async () => {
    destinationRepository.findOneBy.mockResolvedValue(null);

    await expect(service.findOne('id-tidak-ada')).rejects.toThrow(AppException);
  });
});
