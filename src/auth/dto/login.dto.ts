import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class LoginDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsNotEmpty({ message: 'Email harus diisi' })
  @IsEmail({}, { message: 'Format email tidak valid' })
  @MaxLength(150, { message: 'Email maksimal 150 karakter' })
  readonly email: string;

  // Di login password TIDAK dicek kekuatannya (akun lama harus tetap bisa masuk)
  @IsNotEmpty({ message: 'Password harus diisi' })
  @IsString({ message: 'Password harus berupa teks' })
  @MaxLength(72, { message: 'Password maksimal 72 karakter' })
  readonly password: string;
}
