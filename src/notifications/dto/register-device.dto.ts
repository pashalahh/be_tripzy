import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export class RegisterDeviceDto {
  @IsString({ message: 'Token perangkat harus berupa teks' })
  @MinLength(20, { message: 'Token perangkat tidak valid' })
  @MaxLength(512, { message: 'Token perangkat terlalu panjang' })
  token: string;

  @IsIn(['ANDROID', 'IOS', 'WEB'], { message: 'Platform harus ANDROID, IOS, atau WEB' })
  platform: 'ANDROID' | 'IOS' | 'WEB';
}
