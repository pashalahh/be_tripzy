import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class CreateRatingDto {
  @IsInt({ message: 'Nilai harus berupa angka bulat' })
  @Min(1, { message: 'Nilai minimal 1' })
  @Max(5, { message: 'Nilai maksimal 5' })
  score: number;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Komentar harus berupa teks' })
  @MaxLength(500, { message: 'Komentar maksimal 500 karakter' })
  comment?: string;
}
