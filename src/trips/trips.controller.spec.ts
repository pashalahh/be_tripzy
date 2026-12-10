import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { TripsController } from './trips.controller.js';
import { TripsService } from './trips.service.js';
import { RecommendationsService } from './recommendations.service.js';

describe('TripsController', () => {
  let controller: TripsController;
  const tripsService = { findAll: vi.fn(), findOne: vi.fn() };
  const recommendationsService = { recommend: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [TripsController],
      providers: [
        { provide: TripsService, useValue: tripsService },
        { provide: RecommendationsService, useValue: recommendationsService },
        { provide: JwtService, useValue: {} },
        { provide: DataSource, useValue: {} },
      ],
    }).compile();

    controller = module.get<TripsController>(TripsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('findAll meneruskan query ke service', () => {
    const query = { page: 1, limit: 10 } as never;
    controller.findAll(query);
    expect(tripsService.findAll).toHaveBeenCalledWith(query);
  });

  it('findOne meneruskan id ke service', () => {
    const user = { sub: 'u1', role: 'WISATAWAN' } as never;
    controller.findOne(user, 'trip-1');
    expect(tripsService.findOne).toHaveBeenCalledWith('trip-1', user);
  });

  it('recommendations meneruskan query ke RecommendationsService (bukan dibaca sebagai :id)', () => {
    const query = { people: 2, limit: 10 } as never;
    controller.recommendations(query);
    expect(recommendationsService.recommend).toHaveBeenCalledWith(query);
  });
});
