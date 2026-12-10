import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RolesService } from './roles.service.js';
import { AssignRoleDto, AuditQueryDto, CreateRoleDto, SetRolePermissionsDto, UpdateRoleDto } from './dto/rbac.dto.js';
import { PermissionsGuard } from './permissions.guard.js';
import { RequirePermissions } from './require-permissions.decorator.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

@ApiTags('Admin: Role & Permission (RBAC)')
@ApiBearerAuth()
@Controller()
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Roles(UserRole.ADMIN)
export class RbacController {
  constructor(private readonly rolesService: RolesService) {}

  // ----- membaca (ADMIN biasa boleh) -----
  @ApiOperation({ summary: 'Daftar role + jumlah izin dan pengguna' })
  @Get('roles')
  @RequirePermissions('role.read')
  list() {
    return this.rolesService.listRoles();
  }

  @ApiOperation({ summary: 'Katalog permission. Filter: ?subject=Rating' })
  @Get('permissions')
  @RequirePermissions('permission.read')
  permissions(@Query('subject') subject?: string) {
    return this.rolesService.listPermissions(subject);
  }

  @ApiOperation({ summary: 'Audit log perubahan role/permission (hanya SUPERADMIN)' })
  @Get('rbac/audit-logs')
  @RequirePermissions('rbac.audit')
  audit(@Query() query: AuditQueryDto) {
    return this.rolesService.auditLogs(query);
  }

  @ApiOperation({ summary: 'Role milik seorang pengguna' })
  @Get('users/:userId/roles')
  @RequirePermissions('role.read')
  userRoles(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.rolesService.userRoles(userId);
  }

  @ApiOperation({ summary: 'Detail role beserta daftar izinnya' })
  @Get('roles/:id')
  @RequirePermissions('role.read')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.rolesService.getRole(id);
  }

  // ----- mengubah (hanya SUPERADMIN: role.manage / role.assign) -----
  @ApiOperation({ summary: 'Buat role baru' })
  @Post('roles')
  @RequirePermissions('role.manage')
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreateRoleDto) {
    return this.rolesService.createRole(user, dto);
  }

  @ApiOperation({ summary: 'Ubah sebagian data role (deskripsi / aktif)' })
  @Patch('roles/:id')
  @RequirePermissions('role.manage')
  update(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRoleDto) {
    return this.rolesService.updateRole(user, id, dto);
  }

  @ApiOperation({ summary: 'Ganti seluruh daftar izin sebuah role' })
  @Patch('roles/:id/permissions')
  @RequirePermissions('role.manage')
  setPermissions(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetRolePermissionsDto) {
    return this.rolesService.setPermissions(user, id, dto);
  }

  @ApiOperation({ summary: 'Hapus role (bukan bawaan, tidak sedang dipakai)' })
  @Delete('roles/:id')
  @HttpCode(200)
  @RequirePermissions('role.manage')
  remove(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.rolesService.deleteRole(user, id);
  }

  @ApiOperation({ summary: 'Berikan role kepada pengguna' })
  @Post('users/:userId/roles')
  @RequirePermissions('role.assign')
  assign(@CurrentUser() user: JwtPayload, @Param('userId', ParseUUIDPipe) userId: string, @Body() dto: AssignRoleDto) {
    return this.rolesService.assign(user, userId, dto);
  }

  @ApiOperation({ summary: 'Cabut role dari pengguna' })
  @Delete('users/:userId/roles/:roleId')
  @HttpCode(200)
  @RequirePermissions('role.assign')
  revoke(
    @CurrentUser() user: JwtPayload,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('roleId', ParseUUIDPipe) roleId: string,
  ) {
    return this.rolesService.revoke(user, userId, roleId);
  }
}

// Semua peran boleh melihat izinnya sendiri (untuk menampilkan/menyembunyikan menu di aplikasi)
@ApiTags('Admin: Role & Permission (RBAC)')
@ApiBearerAuth()
@Controller('me/permissions')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.WISATAWAN, UserRole.BIRO, UserRole.ADMIN)
export class MyPermissionsController {
  constructor(private readonly rolesService: RolesService) {}

  @ApiOperation({ summary: 'Role dan izin efektif akun saya' })
  @Get()
  mine(@CurrentUser() user: JwtPayload) {
    return this.rolesService.myPermissions(user);
  }
}
