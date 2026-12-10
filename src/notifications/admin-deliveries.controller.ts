import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminDeliveriesService } from './admin-deliveries.service.js';
import { DeliveryQueryDto } from './dto/delivery-query.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { UserRole } from '../user/enums/user-role.enum.js';

@ApiTags('Admin: Pemantau Email & Push')
@ApiBearerAuth()
@Controller('admin/notification-deliveries')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Roles(UserRole.ADMIN)
@RequirePermissions('notification.monitor')
export class AdminDeliveriesController {
  constructor(private readonly service: AdminDeliveriesService) {}

  @ApiOperation({ summary: 'Ringkasan jumlah pengiriman per kanal dan status' })
  @Get('summary')
  summary() {
    return this.service.summary();
  }

  @ApiOperation({ summary: 'Daftar pengiriman. Contoh: ?status=FAILED&channel=EMAIL' })
  @Get()
  list(@Query() query: DeliveryQueryDto) {
    return this.service.list(query);
  }

  @ApiOperation({ summary: 'Kirim ulang SEMUA pengiriman yang gagal' })
  @Post('retry-failed')
  @HttpCode(200)
  retryAll() {
    return this.service.retryAllFailed();
  }

  @ApiOperation({ summary: 'Kirim ulang satu pengiriman yang gagal/dilewati' })
  @Post(':id/retry')
  @HttpCode(200)
  retry(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.retry(id);
  }
}
