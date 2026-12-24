import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { WeatherService } from './weather.service.js';
import { WeatherPreviewQueryDto } from './dto/weather-preview-query.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

@ApiTags('Cuaca')
@ApiBearerAuth()
@Controller()
@UseGuards(AuthGuard, RolesGuard)
export class WeatherController {
  constructor(private readonly weather: WeatherService) {}

  @ApiOperation({ summary: 'Prediksi cuaca harian sebuah trip' })
  @Get('trips/:id/weather')
  @Roles(UserRole.WISATAWAN, UserRole.BIRO, UserRole.ADMIN)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  forTrip(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.weather.getForTripForUser(id, user);
  }

  @ApiOperation({ summary: 'Pratinjau cuaca saat Biro menyusun trip (belum disimpan)' })
  @Get('bureaus/me/weather-preview')
  @Roles(UserRole.BIRO)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async preview(@Query() query: WeatherPreviewQueryDto) {
    return { days: await this.weather.preview(query.destinationId, query.startDate, query.endDate) };
  }
}