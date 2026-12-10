import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { PHONE_ID_REGEX } from '../../common/constants/regex.constant.js';
import { StrongPassword } from '../../common/decorators/strong-password.decorator.js';

// Register tab "Daftar sebagai Wisatawan"
export class RegisterDto {
  @IsNotEmpty({ message: 'Nama harus diisi' })
  @IsString({ message: 'Nama harus berupa teks' })
  @MaxLength(100, { message: 'Nama maksimal 100 karakter' })
  readonly name: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsNotEmpty({ message: 'Email harus diisi' })
  @IsEmail({}, { message: 'Format email tidak valid' })
  @MaxLength(150, { message: 'Email maksimal 150 karakter' })
  readonly email: string;

  @IsNotEmpty({ message: 'Nomor HP harus diisi' })
  @Matches(PHONE_ID_REGEX, { message: 'Format nomor HP tidak valid (contoh: 081234567890)' })
  readonly phone: string;

  @StrongPassword()
  readonly password: string;

  @IsNotEmpty({ message: 'Confirm Password harus diisi' })
  readonly confirmPassword: string;
}
