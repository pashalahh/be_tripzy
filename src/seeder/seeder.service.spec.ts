import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SeederService } from './seeder.service.js';
import { UserService } from '../user/user.service.js';
import { Category } from '../categories/entities/category.entity.js';
import { Destination } from '../destinations/entities/destination.entity.js';
import { VehicleType } from '../vehicle_types/entities/vehicle-type.entity.js';

describe('SeederService', () => {
  let service: SeederService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SeederService,
        { provide: ConfigService, useValue: { get: () => undefined } },
        { provide: UserService, useValue: {} },
        { provide: getRepositoryToken(Category), useValue: {} },
        { provide: getRepositoryToken(Destination), useValue: {} },
        { provide: getRepositoryToken(VehicleType), useValue: {} },
      ],
    }).compile();

    service = module.get<SeederService>(SeederService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
