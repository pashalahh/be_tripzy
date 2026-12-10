import { PartialType } from '@nestjs/mapped-types';
import { CreateCategoryDto } from './create-category.dto.js';

// PATCH: semua kolom opsional. Yang dikirim saja yang diubah, sisanya dibiarkan.
// Aturan isi (panjang, tipe, rentang) tetap sama dengan saat membuat data.
export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}
