import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { PermissionsService } from '../rbac/permissions.service.js';
import { AdminBookingsController } from './admin-bookings.controller.js';
import { AdminBookingsService } from './admin-bookings.service.js';
import { BookingLogsService } from './booking-logs.service.js';

describe('AdminBookingsController', () => {
  let controller: AdminBookingsController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminBookingsController],
      providers: [
        { provide: AdminBookingsService, useValue: {} },
        { provide: BookingLogsService, useValue: {} },
        { provide: JwtService, useValue: {} },
        { provide: DataSource, useValue: {} },
        { provide: PermissionsService, useValue: {} },
      ],
    }).compile();

    controller = module.get<AdminBookingsController>(AdminBookingsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
