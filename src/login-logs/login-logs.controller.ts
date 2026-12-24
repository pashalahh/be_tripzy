import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { LoginLogsService } from './login-logs.service.js';
import { LoginLogQueryDto } from './dto/login-log-query.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { UserRole } from '../user/enums/user-role.enum.js';

// Log login (FR-D06): hanya ADMIN, hanya baca
@ApiTags('Admin: Log Login')
@ApiBearerAuth()
@Controller('admin/login-logs')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Roles(UserRole.ADMIN)
@RequirePermissions('loginlog.view')
export class LoginLogsController {
  constructor(private readonly loginLogsService: LoginLogsService) {}

  // Mengambil daftar riwayat percobaan login dengan filter tanggal WIB, email, dan status
  @ApiOperation({ summary: 'Log login (filter tanggal WIB, email, berhasil/gagal)' })
  @Get()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  findAll(@Query() query: LoginLogQueryDto) {
    return this.loginLogsService.findAll(query);
  }
}