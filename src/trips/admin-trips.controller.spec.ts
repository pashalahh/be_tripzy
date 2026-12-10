import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { PermissionsService } from '../rbac/permissions.service.js';
import { vi } from 'vitest';
import { AdminTripsController } from './admin-trips.controller.js';
import { AdminTripsService } from './admin-trips.service.js';
import { UserRole } from '../user/enums/user-role.enum.js';

describe('AdminTripsController', () => {
  let controller: AdminTripsController;
  const service = { hide: vi.fn(), unhide: vi.fn(), findAll: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminTripsController],
      providers: [
        { provide: AdminTripsService, useValue: service },
        { provide: JwtService, useValue: {} },
        { provide: DataSource, useValue: {} },
        { provide: PermissionsService, useValue: {} },
      ],
    }).compile();

    controller = module.get<AdminTripsController>(AdminTripsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('hide meneruskan id Admin, id trip, dan alasan', () => {
    const admin = { sub: 'admin-1', email: 'a@mail.com', role: UserRole.ADMIN };
    controller.hide(admin, 'trip-1', { reason: 'Foto tidak sesuai' });
    expect(service.hide).toHaveBeenCalledWith('trip-1', 'admin-1', { reason: 'Foto tidak sesuai' });
  });
});
