import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { Category } from './entities/category.entity.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';
import { slugify } from '../common/utils/slug.util.js';

@Injectable()
export class CategoriesService {
  // Fungsi untuk akses ke database
  constructor(
    @InjectRepository(Category)
    private readonly categoryRepository: Repository<Category>,
  ) {}

  // logic menampilkan data
  async findAll(): Promise<Category[]> {
    // select * from categories where deleted_at is null order by name
    return await this.categoryRepository.find({
      order: { name: 'ASC' },
    });
  }

  // simpan data kategori
  async simpanData(createCategoryDto: CreateCategoryDto): Promise<Category> {
    await this.pastikanNamaBelumDipakai(createCategoryDto.name);

    const newCategory = this.categoryRepository.create({
      ...createCategoryDto,
      slug: slugify(createCategoryDto.name),
    });

    return await this.categoryRepository.save(newCategory);
  }

  // Menampilkan data berdasarkan id
  async findOne(id: string): Promise<Category> {
    const category = await this.categoryRepository.findOneBy({ id });

    if (!category) {
      throw new NotFoundException(`Kategori ${id} tidak ditemukan`);
    }

    return category;
  }

  // update data kategori
  async updateData(id: string, updateCategoryDto: UpdateCategoryDto): Promise<Category> {
    const category = await this.findOne(id);

    // Nama hanya dicek & slug hanya dibuat ulang jika nama memang dikirim
    if (updateCategoryDto.name !== undefined) {
      await this.pastikanNamaBelumDipakai(updateCategoryDto.name, id);
    }

    const updatedCategory = this.categoryRepository.merge(category, {
      ...updateCategoryDto,
      ...(updateCategoryDto.name !== undefined && { slug: slugify(updateCategoryDto.name) }),
    });

    return await this.categoryRepository.save(updatedCategory);
  }

  // hapus data kategori (soft delete)
  async hapusData(id: string): Promise<{ message: string; deletedId: string }> {
    await this.findOne(id);

    await this.categoryRepository.softDelete(id);

    return {
      message: `Data ${id} berhasil dihapus`,
      deletedId: id,
    };
  }

  // name & slug UNIQUE di database (termasuk data yang sudah di-soft-delete),
  // jadi dicek dulu agar errornya ramah, bukan error 500 dari database
  private async pastikanNamaBelumDipakai(name: string, ignoreId?: string) {
    const exists = await this.categoryRepository.findOne({
      where: ignoreId
        ? [
            { name, id: Not(ignoreId) },
            { slug: slugify(name), id: Not(ignoreId) },
          ]
        : [{ name }, { slug: slugify(name) }],
      withDeleted: true,
    });

    if (exists) {
      throw new ConflictException(`Kategori "${name}" sudah ada`);
    }
  }
}
