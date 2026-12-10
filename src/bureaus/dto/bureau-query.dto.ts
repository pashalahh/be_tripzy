import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { VerificationStatus } from '../enums/verification-status.enum.js';

// Contoh: GET /admin/bureaus?status=PENDING&search=wirawan&page=1&limit=10
export class BureauQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(VerificationStatus, {
    message: 'Status harus UNVERIFIED, PENDING, VERIFIED, atau REJECTED',
  })
  readonly status?: VerificationStatus;

  @IsOptional()
  @IsString({ message: 'Kata kunci harus berupa teks' })
  @MaxLength(100, { message: 'Kata kunci maksimal 100 karakter' })
  readonly search?: string;
}
