import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { TripStatus } from '../enums/trip-status.enum.js';

// Contoh: GET /bureaus/me/trips?status=DRAFT&search=bromo&page=1&limit=10
export class BureauTripQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(TripStatus, { message: 'Status harus DRAFT, PUBLISHED, CLOSED, CANCELLED, atau COMPLETED' })
  readonly status?: TripStatus;

  @IsOptional()
  @IsString({ message: 'Kata kunci harus berupa teks' })
  @MaxLength(100, { message: 'Kata kunci maksimal 100 karakter' })
  readonly search?: string;
}
