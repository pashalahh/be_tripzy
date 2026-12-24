import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PHONE_ID_REGEX } from '../../common/constants/regex.constant.js';
import { MAX_PARTICIPANTS_PER_BOOKING } from '../booking.constants.js';

export class BookingPassengerInputDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Nama peserta harus diisi' })
  @IsString({ message: 'Nama peserta harus berupa teks' })
  @MaxLength(100, { message: 'Nama peserta maksimal 100 karakter' })
  readonly fullName: string;

  @IsOptional()
  @Matches(PHONE_ID_REGEX, { message: 'Format nomor HP peserta tidak valid' })
  readonly phone?: string;
}

// POST /bookings
export class CreateBookingDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsNotEmpty({ message: 'Trip harus dipilih' })
  @IsUUID('4', { message: 'ID trip tidak valid' })
  readonly tripId: string;

  @IsInt({ message: 'Jumlah peserta harus berupa angka bulat' })
  @Min(1, { message: 'Jumlah peserta minimal 1' })
  @Max(MAX_PARTICIPANTS_PER_BOOKING, {
    message: `Jumlah peserta maksimal ${MAX_PARTICIPANTS_PER_BOOKING} per pesanan`,
  })
  readonly participantCount: number;

  @IsOptional()
  @IsUUID('4', { message: 'ID titik jemput tidak valid' })
  readonly pickupPointId?: string;

  @IsOptional()
  @IsString({ message: 'Catatan harus berupa teks' })
  @MaxLength(500, { message: 'Catatan maksimal 500 karakter' })
  readonly notes?: string;

  // Wajib sebanyak participantCount. Khusus pesanan 1 orang boleh dikosongkan:
  // data peserta otomatis diambil dari profil pemesan (FR-W06).
  @IsOptional()
  @IsArray({ message: 'Data peserta harus berupa daftar' })
  @ArrayMaxSize(MAX_PARTICIPANTS_PER_BOOKING, { message: 'Terlalu banyak peserta' })
  @ValidateNested({ each: true })
  @Type(() => BookingPassengerInputDto)
  readonly passengers?: BookingPassengerInputDto[];
}
