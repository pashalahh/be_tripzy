import { PartialType } from '@nestjs/mapped-types';
import { CreateVehicleTypeDto } from './create-vehicle-type.dto.js';

// PATCH: semua kolom opsional. Yang dikirim saja yang diubah, sisanya dibiarkan.
// Aturan isi (panjang, tipe, rentang) tetap sama dengan saat membuat data.
export class UpdateVehicleTypeDto extends PartialType(CreateVehicleTypeDto) {}
