import { OmitType, PartialType } from '@nestjs/mapped-types';
import { IsBoolean, IsOptional } from 'class-validator';
import { CreateUserDto } from './create-user.dto.js';

// Admin mengubah data user. "role" sengaja DIHILANGKAN: peran akun yang sudah ada
// tidak boleh diubah (mencegah Wisatawan tiba-tiba menjadi Admin tanpa jejak).
export class UpdateUserDto extends PartialType(OmitType(CreateUserDto, ['role'] as const)) {
  // Admin bisa memblokir / mengaktifkan akun
  @IsOptional()
  @IsBoolean({ message: 'isActive harus berupa true/false' })
  readonly isActive?: boolean;
}
