import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { TripStatus } from '../enums/trip-status.enum.js';

// Contoh: GET /admin/trips?status=PUBLISHED&isHidden=false&search=bromo&bureauId=...
export class AdminTripQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(TripStatus, { message: 'Status harus DRAFT, PUBLISHED, CLOSED, CANCELLED, atau COMPLETED' })
  readonly status?: TripStatus;

  // Hanya "true"/"false" yang diterima. Nilai lain dibiarkan apa adanya agar IsBoolean menolaknya
  // (ToBoolean bawaan mengubah semua selain "true" menjadi false secara diam-diam).
  @IsOptional()
  @Transform(({ obj }: { obj: Record<string, unknown> }) => {
    const raw = obj.isHidden;
    if (raw === undefined || raw === '') return undefined;
    if (raw === true || raw === 'true') return true;
    if (raw === false || raw === 'false') return false;
    return raw;
  })
  @IsBoolean({ message: 'isHidden harus true atau false' })
  readonly isHidden?: boolean;

  @IsOptional()
  @IsUUID('4', { message: 'ID Biro tidak valid' })
  readonly bureauId?: string;

  // Dicocokkan ke judul trip, nama destinasi, dan nama Biro
  @IsOptional()
  @IsString({ message: 'Kata kunci harus berupa teks' })
  @MaxLength(100, { message: 'Kata kunci maksimal 100 karakter' })
  readonly search?: string;
}
