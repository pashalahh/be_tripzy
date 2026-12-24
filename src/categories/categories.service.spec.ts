import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { CategoriesService } from './categories.service.js';
import { Category } from './entities/category.entity.js';
import { AppException } from '../common/exceptions/app.exception.js';

describe('CategoriesService', () => {
  let service: CategoriesService;

  const categoryRepository = {
    find: vi.fn(),
    findOne: vi.fn(),
    findOneBy: vi.fn(),
    create: vi.fn((data) => data),
    save: vi.fn((data) => Promise.resolve(data)),
    merge: vi.fn(),
    softDelete: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CategoriesService,
        { provide: getRepositoryToken(Category), useValue: categoryRepository },
      ],
    }).compile();

    service = module.get<CategoriesService>(CategoriesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('simpanData membuat slug otomatis dari name', async () => {
    categoryRepository.findOne.mockResolvedValue(null); // nama belum dipakai

    const result = await service.simpanData({ name: 'Alam Bebas' });

    expect(result.slug).toBe('alam-bebas');
  });

  it('findOne melempar AppException jika tidak ada', async () => {
    categoryRepository.findOneBy.mockResolvedValue(null);

    await expect(service.findOne('id-tidak-ada')).rejects.toThrow(AppException);
  });
});
