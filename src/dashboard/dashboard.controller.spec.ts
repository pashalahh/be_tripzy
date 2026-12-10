import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { PermissionsService } from '../rbac/permissions.service.js';
import { DashboardController } from './dashboard.controller.js';
import { UserDashboardService } from './user-dashboard.service.js';
import { AdminDashboardService } from './admin-dashboard.service.js';
import { UserRole } from '../user/enums/user-role.enum.js';

describe('DashboardController', () => {
  let controller: DashboardController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        { provide: JwtService, useValue: {} },
        { provide: DataSource, useValue: {} },
        { provide: PermissionsService, useValue: {} },
        { provide: AdminDashboardService, useValue: {} },
        { provide: UserDashboardService, useValue: {} },
      ],
    }).compile();

    controller = module.get<DashboardController>(DashboardController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('admin() mengembalikan halaman ADMIN', () => {
    const result = controller.admin({
      sub: 'id-1',
      email: 'admin@tripzy.com',
      role: UserRole.ADMIN,
    });

    expect(result.page).toBe('ADMIN');
  });
});
