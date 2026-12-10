import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

// Dipakai untuk POST /auth/refresh dan POST /auth/logout
export class RefreshTokenDto {
  @IsNotEmpty({ message: 'Refresh token harus diisi' })
  @IsString({ message: 'Refresh token harus berupa teks' })
  @MaxLength(255, { message: 'Refresh token tidak valid' })
  readonly refreshToken: string;
}
