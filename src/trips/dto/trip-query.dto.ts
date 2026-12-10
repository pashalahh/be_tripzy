import { IsEnum, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { IsDateOnly } from '../../common/decorators/is-date-only.decorator.js';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { TripSort } from '../enums/trip-sort.enum.js';

// Contoh: GET /trips?search=bromo&province=Jawa Timur&minPrice=500000&maxPrice=1000000
//              &dateFrom=2026-12-01&dateTo=2026-12-31&sort=CHEAPEST&page=1&limit=10
export class TripQueryDto extends PaginationQueryDto {
  // Dicocokkan ke judul trip, nama destinasi, dan nama Biro
  @IsOptional()
  @IsString({ message: 'Kata kunci harus berupa teks' })
  @MaxLength(100, { message: 'Kata kunci maksimal 100 karakter' })
  readonly search?: string;

  @IsOptional()
  @IsUUID('4', { message: 'ID destinasi tidak valid' })
  readonly destinationId?: string;

  @IsOptional()
  @IsString({ message: 'Provinsi harus berupa teks' })
  @MaxLength(80, { message: 'Provinsi maksimal 80 karakter' })
  readonly province?: string;

  @IsOptional()
  @IsUUID('4', { message: 'ID kategori tidak valid' })
  readonly categoryId?: string;

  @IsOptional()
  @Type(() => Number)
  @Min(0, { message: 'Harga minimum tidak boleh negatif' })
  readonly minPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @Min(0, { message: 'Harga maksimum tidak boleh negatif' })
  readonly maxPrice?: number;

  // Rentang TANGGAL BERANGKAT
  @IsOptional()
  @IsDateOnly({ message: 'dateFrom harus berformat YYYY-MM-DD' })
  readonly dateFrom?: string;

  @IsOptional()
  @IsDateOnly({ message: 'dateTo harus berformat YYYY-MM-DD' })
  readonly dateTo?: string;

  @IsOptional()
  @IsEnum(TripSort, { message: 'Urutan harus NEWEST, OLDEST, atau CHEAPEST' })
  readonly sort: TripSort = TripSort.NEWEST;
}
