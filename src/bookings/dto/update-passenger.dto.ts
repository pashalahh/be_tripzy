import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { PHONE_ID_REGEX } from '../../common/constants/regex.constant.js';

// PATCH /bookings/:id/passengers/:passengerId. Semua kolom opsional, minimal salah satu diisi.
export class UpdatePassengerDto {
  @IsOptional()
  @IsNotEmpty({ message: 'Nama peserta tidak boleh kosong' })
  @IsString({ message: 'Nama peserta harus berupa teks' })
  @MaxLength(100, { message: 'Nama peserta maksimal 100 karakter' })
  readonly fullName?: string;

  @IsOptional()
  @Matches(PHONE_ID_REGEX, { message: 'Format nomor HP peserta tidak valid' })
  readonly phone?: string;
}
