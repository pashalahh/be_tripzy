import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { IsDateOnly } from '../../common/decorators/is-date-only.decorator.js';
import { ToBoolean } from '../../common/utils/transform.util.js';

// Contoh: GET /admin/login-logs?success=false&search=rani&dateFrom=2026-12-01&page=1&limit=20
export class LoginLogQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Kata kunci harus berupa teks' })
  @MaxLength(100, { message: 'Kata kunci maksimal 100 karakter' })
  readonly search?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean({ message: 'success harus true atau false' })
  readonly success?: boolean;

  @IsOptional()
  @IsDateOnly({ message: 'dateFrom harus berformat YYYY-MM-DD yang valid' })
  readonly dateFrom?: string;

  @IsOptional()
  @IsDateOnly({ message: 'dateTo harus berformat YYYY-MM-DD yang valid' })
  readonly dateTo?: string;
}