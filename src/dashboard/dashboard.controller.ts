import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { AdminDashboardService } from './admin-dashboard.service.js';
import { UserDashboardService } from './user-dashboard.service.js';

@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Throttle({ default: { limit: 30, ttl: 60_000 } })
export class DashboardController {
  constructor(
    private readonly adminDashboardService: AdminDashboardService,
    private readonly userDashboardService: UserDashboardService,
  ) {}

  // Mengembalikan seluruh angka ringkasan statistik untuk halaman dashboard Admin
  @ApiOperation({ summary: 'Ringkasan statistik beranda Admin' })
  @RequirePermissions('dashboard.admin')
  @Get('admin/summary')
  @Roles(UserRole.ADMIN)
  adminSummary() {
    return this.adminDashboardService.summary();
  }

  // Mengembalikan profil singkat dan status akses halaman beranda Admin
  @ApiOperation({ summary: 'Halaman beranda Admin' })
  @RequirePermissions('dashboard.admin')
  @Get('admin')
  @Roles(UserRole.ADMIN)
  admin(@CurrentUser() user: JwtPayload) {
    return { page: 'ADMIN', message: 'Selamat datang di halaman Admin', user: this.safeUser(user) };
  }

  // Mengembalikan ringkasan beranda milik Wisatawan yang sedang login
  @ApiOperation({ summary: 'Halaman beranda dan ringkasan Wisatawan' })
  @Get('wisatawan')
  @Roles(UserRole.WISATAWAN)
  async wisatawan(@CurrentUser() user: JwtPayload) {
    return {
      page: 'WISATAWAN',
      message: 'Selamat datang di halaman Wisatawan',
      user: this.safeUser(user),
      summary: await this.userDashboardService.wisatawan(user.sub),
    };
  }

  // Mengembalikan ringkasan beranda milik Biro yang sedang login
  @ApiOperation({ summary: 'Halaman beranda dan ringkasan Biro' })
  @Get('biro')
  @Roles(UserRole.BIRO)
  async biro(@CurrentUser() user: JwtPayload) {
    return {
      page: 'BIRO',
      message: 'Selamat datang di halaman Biro',
      user: this.safeUser(user),
      summary: await this.userDashboardService.biro(user.sub),
    };
  }

  // Menyaring klaim internal JWT (iat, exp, dll.) agar hanya identitas dasar yang dikirim ke client
  private safeUser(user: JwtPayload) {
    return { sub: user.sub, email: user.email, role: user.role };
  }
}