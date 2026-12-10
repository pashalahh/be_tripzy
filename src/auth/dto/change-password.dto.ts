import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { StrongPassword } from '../../common/decorators/strong-password.decorator.js';

// PATCH /auth/change-password (user sudah login, wajib memasukkan password lama)
export class ChangePasswordDto {
  @IsNotEmpty({ message: 'Password lama harus diisi' })
  @IsString({ message: 'Password lama harus berupa teks' })
  @MaxLength(72, { message: 'Password lama tidak valid' })
  readonly oldPassword: string;

  @StrongPassword()
  readonly newPassword: string;

  @IsNotEmpty({ message: 'Confirm password baru harus diisi' })
  readonly confirmNewPassword: string;
}
