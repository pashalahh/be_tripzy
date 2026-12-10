import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminTripsService } from './admin-trips.service.js';
import { AdminTripQueryDto } from './dto/admin-trip-query.dto.js';
import { HideTripDto } from './dto/hide-trip.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

// Moderasi trip: hanya ADMIN
@ApiTags('Admin: Trip')
@ApiBearerAuth()
@Controller('admin/trips')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Roles(UserRole.ADMIN)
@RequirePermissions('trip.moderate')
export class AdminTripsController {
  constructor(private readonly adminTripsService: AdminTripsService) {}

  @ApiOperation({ summary: 'Semua trip (filter status, tersembunyi, Biro, cari, paginasi)' })
  @Get()
  findAll(@Query() query: AdminTripQueryDto) {
    return this.adminTripsService.findAll(query);
  }

  @ApiOperation({ summary: 'Detail trip' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminTripsService.findOne(id);
  }

  // Body: { "reason": "Foto tidak sesuai destinasi" }
  @ApiOperation({ summary: 'Sembunyikan trip bermasalah (alasan wajib, Biro diberi notifikasi)' })
  @Patch(':id/hide')
  hide(
    @CurrentUser() admin: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HideTripDto,
  ) {
    return this.adminTripsService.hide(id, admin.sub, dto);
  }

  @ApiOperation({ summary: 'Tampilkan kembali trip yang disembunyikan' })
  @Patch(':id/unhide')
  unhide(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminTripsService.unhide(id);
  }
}
