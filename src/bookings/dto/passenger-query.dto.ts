import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { ToBoolean } from '../../common/utils/transform.util.js';

// GET /bureaus/me/trips/:tripId/passengers?search=TRZ-...&checkedIn=false
export class PassengerQueryDto extends PaginationQueryDto {
  // Daftar peserta perlu dilihat utuh di lapangan, jadi halaman bawaan lebih besar
  readonly limit: number = 50;

  // Cari berdasarkan kode booking atau nama peserta
  @IsOptional()
  @IsString({ message: 'Kata kunci harus berupa teks' })
  @MaxLength(100, { message: 'Kata kunci maksimal 100 karakter' })
  readonly search?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean({ message: 'checkedIn harus true atau false' })
  readonly checkedIn?: boolean;
}

// PATCH .../passengers/:passengerId/check-in  body: { "checkedIn": true }
export class CheckInDto {
  @IsBoolean({ message: 'checkedIn harus true atau false' })
  readonly checkedIn: boolean;
}
