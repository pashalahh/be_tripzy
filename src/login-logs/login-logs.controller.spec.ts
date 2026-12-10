import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { PermissionsService } from '../rbac/permissions.service.js';
import { LoginLogsController } from './login-logs.controller.js';
import { LoginLogsService } from './login-logs.service.js';

describe('LoginLogsController', () => {
  let controller: LoginLogsController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [LoginLogsController],
      providers: [
        { provide: LoginLogsService, useValue: {} },
        { provide: JwtService, useValue: {} },
        { provide: DataSource, useValue: {} },
        { provide: PermissionsService, useValue: {} },
      ],
    }).compile();

    controller = module.get<LoginLogsController>(LoginLogsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
