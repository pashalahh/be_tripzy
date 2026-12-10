import { SetMetadata } from '@nestjs/common';
import { UserRole } from '../../user/enums/user-role.enum.js';

export const ROLES_KEY = 'roles';

// Pemakaian: @Roles(UserRole.ADMIN)  atau  @Roles(UserRole.ADMIN, UserRole.BIRO)
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
