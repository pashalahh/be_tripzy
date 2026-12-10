import { OmitType, PartialType } from '@nestjs/mapped-types';
import { CreateTripDto } from './create-trip.dto.js';

// Biro mengubah trip: semua kolom boleh dikirim sebagian (PATCH).
// "status" dihilangkan: status berubah HANYA lewat endpoint khusus (terbitkan, tutup, batalkan)
// supaya setiap perpindahan status melewati aturannya masing-masing.
// Jika "categoryIds", "pickupPoints", atau "benefits" dikirim, isinya MENGGANTIKAN daftar lama.
export class UpdateTripDto extends PartialType(OmitType(CreateTripDto, ['status'] as const)) {}
