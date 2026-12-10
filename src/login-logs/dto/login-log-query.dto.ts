import { IsBoolean, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { DATE_ONLY_REGEX } from '../../common/constants/regex.constant.js';
import { ToBoolean } from '../../common/utils/transform.util.js';

// Contoh: GET /admin/login-logs?success=false&search=rani&dateFrom=2026-12-01&page=1&limit=20
export class LoginLogQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString({ message: 'Kata kunci harus berupa teks' })
  @MaxLength(100, { message: 'Kata kunci maksimal 100 karakter' })
  readonly search?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean({ message: 'success harus true atau false' })
  readonly success?: boolean;

  @IsOptional()
  @Matches(DATE_ONLY_REGEX, { message: 'dateFrom harus berformat YYYY-MM-DD' })
  readonly dateFrom?: string;

  @IsOptional()
  @Matches(DATE_ONLY_REGEX, { message: 'dateTo harus berformat YYYY-MM-DD' })
  readonly dateTo?: string;
}
