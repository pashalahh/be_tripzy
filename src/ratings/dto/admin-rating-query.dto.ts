import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';

export class AdminRatingQueryDto extends PaginationQueryDto {
  // ?isHidden=true -> hanya yang disembunyikan (antrean moderasi). Kosong ("") diabaikan.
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

  // ?maxScore=2 -> ulasan bintang rendah
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  readonly maxScore?: number;
}