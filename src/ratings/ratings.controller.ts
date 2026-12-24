import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RatingsService } from './ratings.service.js';
import { CreateRatingDto } from './dto/create-rating.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';

@ApiTags('Rating')
@ApiBearerAuth()
@Controller()
@UseGuards(AuthGuard, RolesGuard)
export class RatingsController {
  constructor(private readonly ratingsService: RatingsService) {}

  @ApiOperation({ summary: 'Beri rating untuk pesanan (setelah trip selesai)' })
  @Post('bookings/:bookingId/rating')
  @Roles(UserRole.WISATAWAN)
  create(
    @CurrentUser() user: JwtPayload,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Body() dto: CreateRatingDto,
  ) {
    return this.ratingsService.create(user.sub, bookingId, dto);
  }

  @ApiOperation({ summary: 'Rating saya untuk sebuah pesanan' })
  @Get('bookings/:bookingId/rating')
  @Roles(UserRole.WISATAWAN)
  findMine(@CurrentUser() user: JwtPayload, @Param('bookingId', ParseUUIDPipe) bookingId: string) {
    return this.ratingsService.findMine(user.sub, bookingId);
  }

  @ApiOperation({ summary: 'Ulasan sebuah trip (yang tidak disembunyikan) + rata-rata' })
  @Get('trips/:tripId/ratings')
  @Roles(UserRole.WISATAWAN, UserRole.BIRO, UserRole.ADMIN)
  listForTrip(
    @CurrentUser() user: JwtPayload, // <-- BARU
    @Param('tripId', ParseUUIDPipe) tripId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.ratingsService.listForTrip(tripId, query, user); // <-- BARU: oper user
  }
}