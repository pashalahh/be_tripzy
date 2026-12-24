import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { VehicleTypesService } from './vehicle-types.service.js';
import { VehicleType } from './entities/vehicle-type.entity.js';
import { AppException } from '../common/exceptions/app.exception.js';

describe('VehicleTypesService', () => {
  let service: VehicleTypesService;

  const vehicleTypeRepository = {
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
        VehicleTypesService,
        { provide: getRepositoryToken(VehicleType), useValue: vehicleTypeRepository },
      ],
    }).compile();

    service = module.get<VehicleTypesService>(VehicleTypesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('findOne melempar AppException jika tidak ada', async () => {
    vehicleTypeRepository.findOneBy.mockResolvedValue(null);

    await expect(service.findOne('id-tidak-ada')).rejects.toThrow(AppException);
  });
});
