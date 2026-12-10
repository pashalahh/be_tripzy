import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BureauBookingsService } from './bureau-bookings.service.js';
import { CheckInDto, PassengerQueryDto } from './dto/passenger-query.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

@ApiTags('Biro: Peserta & Check-in')
@ApiBearerAuth()
@Controller('bureaus/me/trips/:tripId/passengers')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.BIRO)
export class BureauBookingsController {
  constructor(private readonly bureauBookingsService: BureauBookingsService) {}

  @ApiOperation({ summary: 'Daftar peserta (pesanan lunas) satu trip: cari kode booking/nama, filter hadir' })
  @Get()
  list(
    @CurrentUser() user: JwtPayload,
    @Param('tripId', ParseUUIDPipe) tripId: string,
    @Query() query: PassengerQueryDto,
  ) {
    return this.bureauBookingsService.listPassengers(user.sub, tripId, query);
  }

  @ApiOperation({ summary: 'Centang / batalkan centang kehadiran peserta' })
  @Patch(':passengerId/check-in')
  checkIn(
    @CurrentUser() user: JwtPayload,
    @Param('tripId', ParseUUIDPipe) tripId: string,
    @Param('passengerId', ParseUUIDPipe) passengerId: string,
    @Body() dto: CheckInDto,
  ) {
    return this.bureauBookingsService.checkIn(user.sub, tripId, passengerId, dto);
  }
}
