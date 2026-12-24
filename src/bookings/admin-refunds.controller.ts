import { Controller, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RefundsService } from './refunds.service.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { UserRole } from '../user/enums/user-role.enum.js';

@ApiTags('Admin: Booking & Refund')
@ApiBearerAuth()
@Controller('admin/bookings')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Roles(UserRole.ADMIN)
@RequirePermissions('refund.process')
export class AdminRefundsController {
  constructor(private readonly refunds: RefundsService) {}

  // Admin boleh memicu refund otomatis kapan saja (mis. setelah Midtrans pulih). Hasilnya:
  // REFUNDED | RETRY_LATER | MANUAL_REQUIRED | SKIPPED. MANUAL_REQUIRED berarti Admin harus
  // mentransfer sendiri lalu memakai "tandai refund selesai" (alur lama tetap ada).
  @ApiOperation({ summary: 'Proses refund otomatis lewat Midtrans untuk satu pesanan' })
  @Post(':id/refund/auto')
  @HttpCode(200)
  async autoRefund(@Param('id', ParseUUIDPipe) id: string) {
    const outcome = await this.refunds.processOne(id, { force: true });
    return { outcome };
  }
}
