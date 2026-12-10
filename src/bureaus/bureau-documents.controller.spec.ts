import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { BureauDocumentsController } from './bureau-documents.controller.js';
import { BureauDocumentsService } from './bureau-documents.service.js';

describe('BureauDocumentsController', () => {
  let controller: BureauDocumentsController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [BureauDocumentsController],
      providers: [
        { provide: BureauDocumentsService, useValue: {} },
        { provide: JwtService, useValue: {} },
        { provide: DataSource, useValue: {} },
      ],
    }).compile();

    controller = module.get<BureauDocumentsController>(BureauDocumentsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
