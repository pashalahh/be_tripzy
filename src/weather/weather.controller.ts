import { Controller, Get, HttpStatus, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WeatherService } from './weather.service.js';
import { WeatherPreviewQueryDto } from './dto/weather-preview-query.dto.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { PUBLIC_DETAIL_STATUSES } from '../trips/enums/trip-status.enum.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

@ApiTags('Cuaca')
@ApiBearerAuth()
@Controller()
@UseGuards(AuthGuard, RolesGuard)
export class WeatherController {
  constructor(
    private readonly weather: WeatherService,
    @InjectRepository(Trip) private readonly tripRepository: Repository<Trip>,
  ) {}

  // Prediksi cuaca harian untuk Detail Trip. Aturan siapa boleh melihat sama dengan detail trip/foto trip.
  @ApiOperation({ summary: 'Prediksi cuaca harian sebuah trip' })
  @Get('trips/:id/weather')
  @Roles(UserRole.WISATAWAN, UserRole.BIRO, UserRole.ADMIN)
  async forTrip(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    const trip = await this.tripRepository.findOne({ where: { id }, relations: { bureau: { user: true } } });
    if (!trip || !this.canView(trip, user)) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Trip tidak ditemukan');
    }
    return { tripId: trip.id, ...(await this.weather.getForTrip(trip)) };
  }

  @ApiOperation({ summary: 'Pratinjau cuaca saat Biro menyusun trip (belum disimpan)' })
  @Get('bureaus/me/weather-preview')
  @Roles(UserRole.BIRO)
  async preview(@Query() query: WeatherPreviewQueryDto) {
    return { days: await this.weather.preview(query.destinationId, query.startDate, query.endDate) };
  }

  private canView(trip: Trip, user: JwtPayload): boolean {
    if (user.role === UserRole.ADMIN) return true;
    if (user.role === UserRole.BIRO && trip.bureau?.userId === user.sub) return true;
    if (trip.isCustom) return trip.ownerUserId === user.sub;
    return (
      PUBLIC_DETAIL_STATUSES.includes(trip.status) &&
      !trip.isHidden &&
      trip.bureau?.verificationStatus === VerificationStatus.VERIFIED &&
      trip.bureau?.user?.isActive === true
    );
  }
}
