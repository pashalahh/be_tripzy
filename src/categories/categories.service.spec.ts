import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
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
  const cacheManager = {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CategoriesService,
        { provide: getRepositoryToken(Category), useValue: categoryRepository },
        { provide: CACHE_MANAGER, useValue: cacheManager },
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

  it('findAll mengembalikan data dari cache Redis tanpa query ke database (Cache Hit)', async () => {
    const cached = [{ id: 'cat-1', name: 'Gunung', slug: 'gunung' }] as Category[];
    cacheManager.get.mockResolvedValueOnce(cached);

    const result = await service.findAll();

    expect(result).toEqual(cached);
    expect(categoryRepository.find).not.toHaveBeenCalled();
  });

  it('updateData menghapus cache daftar dan cache detail di Redis (Active Invalidation)', async () => {
    const category = { id: 'cat-1', name: 'Lama', slug: 'lama' } as Category;
    cacheManager.get.mockResolvedValueOnce(undefined);
    categoryRepository.findOneBy.mockResolvedValueOnce(category);
    categoryRepository.findOne.mockResolvedValueOnce(null);
    categoryRepository.merge.mockImplementationOnce((target, update) => ({ ...target, ...update }));
    categoryRepository.save.mockImplementationOnce(async (data) => data);

    await service.updateData('cat-1', { name: 'Baru' });

    expect(cacheManager.del).toHaveBeenCalledWith('tripzy:categories:all');
    expect(cacheManager.del).toHaveBeenCalledWith('tripzy:categories:detail:cat-1');
  });
});
