import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { PHONE_ID_REGEX } from '../../common/constants/regex.constant.js';

// Melengkapi / mengubah profil sendiri (semua role).
// email, password, dan role TIDAK bisa diubah lewat sini.
export class UpdateProfileDto {
  @IsOptional()
  @IsNotEmpty({ message: 'Nama tidak boleh kosong' })
  @IsString({ message: 'Nama harus berupa teks' })
  @MaxLength(100, { message: 'Nama maksimal 100 karakter' })
  readonly name?: string;

  @IsOptional()
  @Matches(PHONE_ID_REGEX, { message: 'Format nomor HP tidak valid (contoh: 081234567890)' })
  readonly phone?: string;

  @IsOptional()
  @IsString({ message: 'Kota harus berupa teks' })
  @MaxLength(80, { message: 'Kota maksimal 80 karakter' })
  readonly city?: string;

  @IsOptional()
  @IsString({ message: 'Provinsi harus berupa teks' })
  @MaxLength(80, { message: 'Provinsi maksimal 80 karakter' })
  readonly province?: string;
}
