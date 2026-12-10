import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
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

// Halaman beranda tiap role. Isinya masih placeholder,
// nanti diisi data asli (statistik admin, trip untuk wisatawan, trip milik biro, dst).
@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
export class DashboardController {
  constructor(
    private readonly adminDashboardService: AdminDashboardService,
    private readonly userDashboardService: UserDashboardService,
  ) {}

  // Ringkasan angka beranda Admin: jumlah pengguna, Biro, trip, pesanan, pendapatan, refund menunggu
  @RequirePermissions('dashboard.admin')
  @Get('admin/summary')
  @Roles(UserRole.ADMIN)
  adminSummary() {
    return this.adminDashboardService.summary();
  }

  @RequirePermissions('dashboard.admin')

  @Get('admin')
  @Roles(UserRole.ADMIN)
  admin(@CurrentUser() user: JwtPayload) {
    return { page: 'ADMIN', message: 'Selamat datang di halaman Admin', user };
  }

  @Get('wisatawan')
  @Roles(UserRole.WISATAWAN)
  async wisatawan(@CurrentUser() user: JwtPayload) {
    return { page: 'WISATAWAN', message: 'Selamat datang di halaman Wisatawan', user, summary: await this.userDashboardService.wisatawan(user.sub) };
  }

  @Get('biro')
  @Roles(UserRole.BIRO)
  async biro(@CurrentUser() user: JwtPayload) {
    return { page: 'BIRO', message: 'Selamat datang di halaman Biro', user, summary: await this.userDashboardService.biro(user.sub) };
  }
}
