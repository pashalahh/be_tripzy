import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsNumberString, Length } from 'class-validator';
import { StrongPassword } from '../../common/decorators/strong-password.decorator.js';

export class ResetPasswordDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsNotEmpty({ message: 'Email harus diisi' })
  @IsEmail({}, { message: 'Format email tidak valid' })
  readonly email: string;

  @IsNotEmpty({ message: 'Kode OTP harus diisi' })
  @IsNumberString({}, { message: 'Kode OTP harus berupa angka' })
  @Length(6, 6, { message: 'Kode OTP harus 6 digit' })
  readonly otp: string;

  // Nama field TETAP newPassword (dibaca factory untuk kode PASSWORD_WEAK)
  @StrongPassword()
  readonly newPassword: string;

  @IsNotEmpty({ message: 'Confirm password baru harus diisi' })
  readonly confirmNewPassword: string;
}
