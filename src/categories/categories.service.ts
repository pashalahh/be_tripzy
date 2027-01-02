import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Not, Repository } from 'typeorm';
import { Category } from './entities/category.entity.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { escapeLike } from '../common/utils/like.util.js';
import { rethrowDbError } from '../common/utils/db-error.util.js';
import { slugify } from '../common/utils/slug.util.js';
import {
  CACHE_NOT_FOUND,
  safeCacheDel,
  safeCacheGet,
  safeCacheSet,
  ttlWithJitter,
} from '../common/utils/cache.util.js';

const CATEGORY_ALL_KEY = 'tripzy:categories:all';
const categoryDetailKey = (id: string) => `tripzy:categories:detail:${id}`;
const CATEGORY_TTL_MS = 300_000; // 5 menit
const NOT_FOUND_TTL_MS = 30_000; // 30 detik (anti Cache Penetration)

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
    // @Optional() agar unit test yang tidak mem-mock CACHE_MANAGER tetap berjalan normal
    @Optional() @Inject(CACHE_MANAGER) private readonly cacheManager?: Cache,
  ) {}

  // Mengambil seluruh kategori aktif secara alfabetis (pola Cache-Aside Redis)
  async findAll(): Promise<Category[]> {
    const cached = await safeCacheGet<Category[]>(this.cacheManager, CATEGORY_ALL_KEY);
    if (cached) return cached;

    const categories = await this.categoryRepository.find({
      order: { name: 'ASC' },
    });

    await safeCacheSet(this.cacheManager, CATEGORY_ALL_KEY, categories, ttlWithJitter(CATEGORY_TTL_MS));
    return categories;
  }

  // Membuat kategori baru beserta slug-nya, lalu menghapus cache daftar (Active Invalidation)
  async simpanData(createCategoryDto: CreateCategoryDto): Promise<Category> {
    const slug = this.buildValidSlug(createCategoryDto.name);
    await this.pastikanNamaBelumDipakai(createCategoryDto.name, slug);

    const newCategory = this.categoryRepository.create({
      ...createCategoryDto,
      description: createCategoryDto.description || null,
      slug,
    });

    try {
      const saved = await this.categoryRepository.save(newCategory);
      await safeCacheDel(this.cacheManager, CATEGORY_ALL_KEY, categoryDetailKey(saved.id));
      return saved;
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Mengambil satu kategori berdasarkan UUID (Cache-Aside + sentinel __NOT_FOUND__ anti Cache Penetration)
  async findOne(id: string): Promise<Category> {
    const cacheKey = categoryDetailKey(id);
    const cached = await safeCacheGet<Category | string>(this.cacheManager, cacheKey);

    if (cached === CACHE_NOT_FOUND) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Kategori tidak ditemukan');
    }
    if (cached) return cached as Category;

    const category = await this.categoryRepository.findOneBy({ id });
    if (!category) {
      await safeCacheSet(this.cacheManager, cacheKey, CACHE_NOT_FOUND, NOT_FOUND_TTL_MS);
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Kategori tidak ditemukan');
    }

    await safeCacheSet(this.cacheManager, cacheKey, category, ttlWithJitter(CATEGORY_TTL_MS));
    return category;
  }

  // Memperbarui data kategori, lalu menghapus cache daftar dan cache detail UUID-nya
  async updateData(id: string, updateCategoryDto: UpdateCategoryDto): Promise<Category> {
    const category = await this.findOne(id);

    let nextSlug: string | undefined;
    if (updateCategoryDto.name !== undefined) {
      nextSlug = this.buildValidSlug(updateCategoryDto.name);
      await this.pastikanNamaBelumDipakai(updateCategoryDto.name, nextSlug, id);
    }

    const updatedCategory = this.categoryRepository.merge(category, {
      ...updateCategoryDto,
      ...(updateCategoryDto.description !== undefined
        ? { description: updateCategoryDto.description || null }
        : {}),
      ...(nextSlug !== undefined ? { slug: nextSlug } : {}),
    });

    try {
      const saved = await this.categoryRepository.save(updatedCategory);
      await safeCacheDel(this.cacheManager, CATEGORY_ALL_KEY, categoryDetailKey(id));
      return saved;
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Melakukan soft-delete kategori setelah cek relasi trip aktif, lalu hapus cache terkait
  async hapusData(id: string): Promise<{ message: string; deletedId: string }> {
    await this.findOne(id);

    const used: { exists: boolean }[] = await this.categoryRepository.manager.query(
      `SELECT EXISTS (
         SELECT 1 FROM trip_categories tc
         JOIN trips t ON t.id = tc.trip_id
        WHERE tc.category_id = $1 AND t.deleted_at IS NULL
       ) AS exists`,
      [id],
    );
    if (used[0]?.exists) {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        'Kategori masih digunakan oleh trip aktif dan tidak dapat dihapus',
      );
    }

    await this.categoryRepository.softDelete(id);
    await safeCacheDel(this.cacheManager, CATEGORY_ALL_KEY, categoryDetailKey(id));

    return {
      message: 'Kategori berhasil dihapus',
      deletedId: id,
    };
  }

  // Membuat slug dari nama dan menolak nama yang hanya berisi simbol/tanda baca (slug kosong)
  private buildValidSlug(name: string): string {
    const slug = slugify(name);
    if (!slug) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Nama kategori harus mengandung minimal satu huruf atau angka',
      );
    }
    return slug;
  }

  // Memeriksa keunikan nama (case-insensitive) dan slug termasuk baris yang sudah di-soft-delete
  private async pastikanNamaBelumDipakai(name: string, slug: string, ignoreId?: string) {
    const exists = await this.categoryRepository.findOne({
      where: ignoreId
        ? [
            { name: ILike(escapeLike(name)), id: Not(ignoreId) },
            { slug, id: Not(ignoreId) },
          ]
        : [{ name: ILike(escapeLike(name)) }, { slug }],
      withDeleted: true,
    });

    if (exists) {
      throw new AppException(HttpStatus.CONFLICT, ErrorCode.CONFLICT, `Kategori "${name}" sudah ada`);
    }
  }
}