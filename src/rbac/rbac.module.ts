import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Role } from './entities/role.entity.js';
import { Permission } from './entities/permission.entity.js';
import { UserRole } from './entities/user-role.entity.js';
import { RolePermission } from './entities/role-permission.entity.js';
import { PermissionAuditLog } from './entities/permission-audit-log.entity.js';
import { PermissionsService } from './permissions.service.js';
import { PermissionsGuard } from './permissions.guard.js';
import { AbilityService } from './ability.service.js';
import { RolesService } from './roles.service.js';
import { RbacSeederService } from './rbac-seeder.service.js';
import { MyPermissionsController, RbacController } from './rbac.controller.js';

// Global: PermissionsGuard dan AbilityService bisa dipakai modul mana pun tanpa mengimpor ulang
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Role, Permission, UserRole, RolePermission, PermissionAuditLog])],
  controllers: [RbacController, MyPermissionsController],
  providers: [PermissionsService, PermissionsGuard, AbilityService, RolesService, RbacSeederService],
  exports: [PermissionsService, PermissionsGuard, AbilityService, RbacSeederService],
})
export class RbacModule {}
