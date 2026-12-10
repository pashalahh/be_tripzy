import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createReadStream } from 'fs';
import { TripsService } from './trips.service.js';
import { RecommendationsService } from './recommendations.service.js';
import { RecommendationQueryDto } from './dto/recommendation-query.dto.js';
import { TripQueryDto } from './dto/trip-query.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

// Trip untuk WISATAWAN: daftar (cari/filter/urut) dan detail.
// Rute statis ditulis SEBELUM rute berparameter (PRD Bab 7.2).
@ApiTags('Wisatawan: Trip')
@ApiBearerAuth()
@Controller('trips')
@UseGuards(AuthGuard, RolesGuard)
export class TripsController {
  constructor(
    private readonly tripsService: TripsService,
    private readonly recommendationsService: RecommendationsService,
  ) {}

  @ApiOperation({ summary: 'Daftar trip: cari, filter (destinasi, provinsi, kategori, harga, tanggal), urut, paginasi' })
  @Get()
  @Roles(UserRole.WISATAWAN)
  findAll(@Query() query: TripQueryDto) {
    return this.tripsService.findAll(query);
  }

  // Rute statis "recommendations" HARUS di atas ":id" supaya tidak dibaca sebagai id
  @ApiOperation({ summary: 'Rekomendasi trip berdasarkan budget, jumlah orang, tanggal, destinasi, kategori, rating, dan cuaca' })
  @Get('recommendations')
  @Roles(UserRole.WISATAWAN)
  recommendations(@Query() query: RecommendationQueryDto) {
    return this.recommendationsService.recommend(query);
  }

  // Foto trip (file gambar). Semua role boleh, tetapi hanya foto trip yang memang boleh dilihatnya.
  @ApiOperation({ summary: 'Buka file foto trip' })
  @Get(':tripId/images/:imageId')
  @Roles(UserRole.WISATAWAN, UserRole.BIRO, UserRole.ADMIN)
  @Header('Cache-Control', 'private, max-age=3600')
  async image(
    @CurrentUser() user: JwtPayload,
    @Param('tripId', ParseUUIDPipe) tripId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    const file = await this.tripsService.getImageFile(tripId, imageId, user);
    return new StreamableFile(createReadStream(file.absolutePath), { type: file.mime });
  }

  @ApiOperation({ summary: 'Detail trip' })
  @Get(':id')
  @Roles(UserRole.WISATAWAN)
  findOne(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.tripsService.findOne(id, user);
  }
}
