import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

// Query filter untuk GET /destinations?province=Bali
export class DestinationQueryDto {
  @IsOptional()
  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  })
  @IsString({ message: 'Provinsi harus berupa teks' })
  @MaxLength(80, { message: 'Provinsi maksimal 80 karakter' })
  readonly province?: string;
}