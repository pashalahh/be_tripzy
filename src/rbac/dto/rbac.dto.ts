import { PartialType, PickType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { BASE_ROLES, type BaseRole } from '../entities/role.entity.js';

export class CreateRoleDto {
  // Huruf besar, angka, garis bawah. Contoh: ADMIN_KEUANGAN
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z][A-Z0-9_]{2,39}$/, { message: 'Nama role 3-40 karakter: huruf besar, angka, garis bawah (diawali huruf)' })
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @IsIn(BASE_ROLES, { message: 'baseRole harus WISATAWAN, BIRO, atau ADMIN' })
  baseRole: BaseRole;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  permissionCodes?: string[];
}

// PATCH: hanya deskripsi dan status aktif yang boleh diubah (nama dan jenis akun tetap)
export class UpdateRoleDto extends PartialType(PickType(CreateRoleDto, ['description'] as const)) {
  @IsOptional()
  @IsBoolean({ message: 'isActive harus true atau false' })
  isActive?: boolean;
}

export class SetRolePermissionsDto {
  // Daftar kode LENGKAP yang diinginkan. Yang tidak ada dalam daftar akan dicabut.
  @IsArray({ message: 'permissionCodes harus berupa daftar' })
  @ArrayMaxSize(200)
  @IsString({ each: true })
  permissionCodes: string[];
}

export class AssignRoleDto {
  @IsUUID('4', { message: 'ID role tidak valid' })
  roleId: string;
}

export class AuditQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(30)
  readonly action?: string;

  @IsOptional()
  @IsUUID('4')
  readonly targetId?: string;
}
