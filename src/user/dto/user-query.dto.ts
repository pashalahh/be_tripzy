import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import { UserRole } from '../enums/user-role.enum.js';

// Contoh: GET /users?role=BIRO&search=rani&page=1&limit=10
export class UserQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(UserRole, { message: 'Role harus WISATAWAN, BIRO, atau ADMIN' })
  readonly role?: UserRole;

  @IsOptional()
  @IsString({ message: 'Kata kunci harus berupa teks' })
  @MaxLength(100, { message: 'Kata kunci maksimal 100 karakter' })
  readonly search?: string;
}
