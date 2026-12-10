import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { IsDateOnly } from '../../common/decorators/is-date-only.decorator.js';

// Contoh: GET /trips/recommendations?budget=1000000&people=4&dateFrom=2026-12-20&categoryId=...
export class RecommendationQueryDto {
  // Anggaran PER ORANG (Rupiah)
  @IsOptional()
  @Type(() => Number)
  @Min(0, { message: 'Budget tidak boleh negatif' })
  readonly budget?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Jumlah orang harus berupa angka bulat' })
  @Min(1, { message: 'Jumlah orang minimal 1' })
  @Max(50, { message: 'Jumlah orang maksimal 50' })
  readonly people: number = 1;

  @IsOptional()
  @IsDateOnly({ message: 'dateFrom harus berformat YYYY-MM-DD' })
  readonly dateFrom?: string;

  @IsOptional()
  @IsDateOnly({ message: 'dateTo harus berformat YYYY-MM-DD' })
  readonly dateTo?: string;

  @IsOptional()
  @IsUUID('4', { message: 'ID destinasi tidak valid' })
  readonly destinationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  readonly province?: string;

  @IsOptional()
  @IsUUID('4', { message: 'ID kategori tidak valid' })
  readonly categoryId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20, { message: 'limit maksimal 20' })
  readonly limit: number = 10;
}
