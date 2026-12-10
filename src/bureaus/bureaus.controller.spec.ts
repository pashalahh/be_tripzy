import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { BureausController } from './bureaus.controller.js';
import { BureausService } from './bureaus.service.js';

describe('BureausController', () => {
  let controller: BureausController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [BureausController],
      providers: [
        { provide: BureausService, useValue: {} },
        { provide: JwtService, useValue: {} },
        { provide: DataSource, useValue: {} },
      ],
    }).compile();

    controller = module.get<BureausController>(BureausController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
