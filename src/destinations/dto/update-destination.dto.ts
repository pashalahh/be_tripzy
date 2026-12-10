import { PartialType } from '@nestjs/mapped-types';
import { CreateDestinationDto } from './create-destination.dto.js';

// PATCH: semua kolom opsional. Yang dikirim saja yang diubah, sisanya dibiarkan.
// Aturan isi (panjang, tipe, rentang) tetap sama dengan saat membuat data.
export class UpdateDestinationDto extends PartialType(CreateDestinationDto) {}
