import { Transform } from 'class-transformer';
import { IsIn, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class RegisterDeviceDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Token perangkat harus berupa teks' })
  @MinLength(20, { message: 'Token perangkat tidak valid' })
  @MaxLength(512, { message: 'Token perangkat terlalu panjang' })
  @Matches(/^\S+$/, { message: 'Token perangkat tidak boleh mengandung spasi' })
  token: string;

  @IsIn(['ANDROID', 'IOS', 'WEB'], { message: 'Platform harus ANDROID, IOS, atau WEB' })
  platform: 'ANDROID' | 'IOS' | 'WEB';
}

export class UnregisterDeviceDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Token perangkat harus berupa teks' })
  @MinLength(20, { message: 'Token perangkat tidak valid' })
  @MaxLength(512, { message: 'Token perangkat terlalu panjang' })
  @Matches(/^\S+$/, { message: 'Token perangkat tidak boleh mengandung spasi' })
  token: string;
}