import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminBookingsService } from './admin-bookings.service.js';
import { BookingLogsService } from './booking-logs.service.js';
import { AdminBookingQueryDto } from './dto/admin-booking-query.dto.js';
import { BookingLogQueryDto } from './dto/booking-log-query.dto.js';
import { MarkRefundedDto } from './dto/mark-refunded.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

@ApiTags('Admin: Booking & Refund')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Roles(UserRole.ADMIN)
export class AdminBookingsController {
  constructor(
    private readonly adminBookingsService: AdminBookingsService,
    private readonly logsService: BookingLogsService,
  ) {}

  @ApiOperation({ summary: 'Semua pesanan. Daftar refund: ?refundStatus=PENDING' })
  @RequirePermissions('booking.view_all')
  @Get('bookings')
  findAll(@Query() query: AdminBookingQueryDto) {
    return this.adminBookingsService.findAll(query);
  }

  // Rute statis ("booking-logs") berbeda segmen dengan "bookings/:id", jadi tidak bentrok
  @ApiOperation({ summary: 'Log perubahan status pesanan (baca saja)' })
  @RequirePermissions('booking.view_all')
  @Get('booking-logs')
  logs(@Query() query: BookingLogQueryDto) {
    return this.logsService.findAll(query);
  }

  @ApiOperation({ summary: 'Detail pesanan lengkap (termasuk rekening refund, pembayaran, riwayat)' })
  @RequirePermissions('booking.view_all')
  @Get('bookings/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminBookingsService.findOne(id);
  }

  @ApiOperation({ summary: 'Tandai refund selesai (setelah uang ditransfer ke Wisatawan)' })
  @RequirePermissions('refund.process')
  @Patch('bookings/:id/refund')
  markRefunded(
    @CurrentUser() admin: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkRefundedDto,
  ) {
    return this.adminBookingsService.markRefunded(id, admin.sub, dto);
  }
}
