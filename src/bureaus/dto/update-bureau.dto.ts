import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { COMPANY_PHONE_REGEX } from '../../common/constants/regex.constant.js';

// Mengubah profil perusahaan Biro. Semua field boleh diubah sebagian.
// Profil dasar (nama & no perusahaan) sudah dibuat otomatis saat Biro mendaftar.
// Kolom whatsapp_admin sudah dihapus (Kamus Data v5): chat sekarang di dalam aplikasi.
export class UpdateBureauDto {
  @IsOptional()
  @IsNotEmpty({ message: 'Nama perusahaan tidak boleh kosong' })
  @IsString({ message: 'Nama perusahaan harus berupa teks' })
  @MaxLength(150, { message: 'Nama perusahaan maksimal 150 karakter' })
  readonly companyName?: string;

  @IsOptional()
  @Matches(COMPANY_PHONE_REGEX, { message: 'Format telepon perusahaan tidak valid' })
  readonly companyPhone?: string;

  @IsOptional()
  @IsString({ message: 'Alamat harus berupa teks' })
  readonly address?: string;

  @IsOptional()
  @IsString({ message: 'Kota harus berupa teks' })
  @MaxLength(80, { message: 'Kota maksimal 80 karakter' })
  readonly city?: string;

  @IsOptional()
  @IsString({ message: 'Deskripsi harus berupa teks' })
  readonly description?: string;
}
