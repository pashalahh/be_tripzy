import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { PermissionsService } from '../rbac/permissions.service.js';
import { AdminBureausController } from './admin-bureaus.controller.js';
import { AdminBureausService } from './admin-bureaus.service.js';

describe('AdminBureausController', () => {
  let controller: AdminBureausController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminBureausController],
      providers: [
        { provide: AdminBureausService, useValue: {} },
        { provide: JwtService, useValue: {} },
        { provide: DataSource, useValue: {} },
        { provide: PermissionsService, useValue: {} },
      ],
    }).compile();

    controller = module.get<AdminBureausController>(AdminBureausController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
