import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { COMPANY_PHONE_REGEX } from '../../common/constants/regex.constant.js';
import { StrongPassword } from '../../common/decorators/strong-password.decorator.js';

// Register tab "Daftar sebagai Biro".
// "name" = nama perusahaan, "phone" = nomor perusahaan (boleh telepon kantor, mis. 031555123).
// Keduanya otomatis menjadi profil Biro (tabel bureaus) saat daftar.
export class RegisterBureauDto {
  @IsNotEmpty({ message: 'Nama perusahaan harus diisi' })
  @IsString({ message: 'Nama perusahaan harus berupa teks' })
  @MaxLength(100, { message: 'Nama perusahaan maksimal 100 karakter' })
  readonly name: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsNotEmpty({ message: 'Email harus diisi' })
  @IsEmail({}, { message: 'Format email tidak valid' })
  @MaxLength(150, { message: 'Email maksimal 150 karakter' })
  readonly email: string;

  @IsNotEmpty({ message: 'Nomor perusahaan harus diisi' })
  @Matches(COMPANY_PHONE_REGEX, { message: 'Format nomor perusahaan tidak valid' })
  readonly phone: string;

  @StrongPassword()
  readonly password: string;

  @IsNotEmpty({ message: 'Confirm Password harus diisi' })
  readonly confirmPassword: string;
}
