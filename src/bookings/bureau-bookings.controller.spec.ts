import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { BureauBookingsController } from './bureau-bookings.controller.js';
import { BureauBookingsService } from './bureau-bookings.service.js';

describe('BureauBookingsController', () => {
  let controller: BureauBookingsController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [BureauBookingsController],
      providers: [
        { provide: BureauBookingsService, useValue: {} },
        { provide: JwtService, useValue: {} },
        { provide: DataSource, useValue: {} },
      ],
    }).compile();

    controller = module.get<BureauBookingsController>(BureauBookingsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
