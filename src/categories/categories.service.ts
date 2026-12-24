import { HttpStatus, Injectable } from '@nestjs/common';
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

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
  ) {}

  // Mengambil seluruh kategori aktif yang diurutkan alfabetis untuk kebutuhan dropdown
  async findAll(): Promise<Category[]> {
    return await this.categoryRepository.find({
      order: { name: 'ASC' },
    });
  }

  // Membuat kategori baru beserta slug-nya setelah memastikan nama & slug unik dan valid
  async simpanData(createCategoryDto: CreateCategoryDto): Promise<Category> {
    const slug = this.buildValidSlug(createCategoryDto.name);
    await this.pastikanNamaBelumDipakai(createCategoryDto.name, slug);

    const newCategory = this.categoryRepository.create({
      ...createCategoryDto,
      description: createCategoryDto.description || null,
      slug,
    });

    try {
      return await this.categoryRepository.save(newCategory);
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Mengambil satu kategori berdasarkan UUID; melempar 404 jika tidak ditemukan
  async findOne(id: string): Promise<Category> {
    const category = await this.categoryRepository.findOneBy({ id });

    if (!category) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Kategori tidak ditemukan');
    }

    return category;
  }

  // Memperbarui data kategori; slug hanya dibuat ulang jika nama ikut diubah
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
      return await this.categoryRepository.save(updatedCategory);
    } catch (error) {
      rethrowDbError(error);
    }
  }

  // Melakukan soft-delete kategori setelah memastikan tidak sedang dipakai oleh trip aktif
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