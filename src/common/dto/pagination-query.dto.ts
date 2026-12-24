import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

// Query paginasi standar untuk seluruh endpoint daftar: ?page=1&limit=10
export class PaginationQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page harus berupa angka bulat' })
  @Min(1, { message: 'page minimal 1' })
  @Max(10_000, { message: 'page maksimal 10000' })
  readonly page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit harus berupa angka bulat' })
  @Min(1, { message: 'limit minimal 1' })
  @Max(100, { message: 'limit maksimal 100' })
  readonly limit: number = 10;
}