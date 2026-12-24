import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createReadStream } from 'fs';
import { MAX_UPLOAD_BYTES } from '../common/constants/security.constant.js';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { TripRequestsService } from './trip-requests.service.js';
import { CreateOfferDto, CreateTripRequestDto, TripRequestQueryDto, UpdateOfferDto, UpdateTripRequestDto } from './dto/trip-request.dto.js';
import { VerifiedBureauGuard } from '../bureaus/guards/verified-bureau.guard.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

// ===================== WISATAWAN =====================
@ApiTags('Request Trip')
@ApiBearerAuth()
@Controller('trip-requests')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.WISATAWAN)
export class TripRequestsController {
  constructor(private readonly service: TripRequestsService) {}

  @ApiOperation({ summary: 'Buat request trip' })
  @Post()
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreateTripRequestDto) {
    return this.service.create(user.sub, dto);
  }

  @ApiOperation({ summary: 'Request trip saya' })
  @Get()
  list(@CurrentUser() user: JwtPayload, @Query() query: TripRequestQueryDto) {
    return this.service.listMine(user.sub, query);
  }

  @ApiOperation({ summary: 'Detail request saya' })
  @Get(':id')
  findOne(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.findMine(user.sub, id);
  }

  @ApiOperation({ summary: 'Ubah sebagian isi request (hanya OPEN dan belum ada penawaran)' })
  @Patch(':id')
  update(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTripRequestDto) {
    return this.service.update(user.sub, id, dto);
  }

  @ApiOperation({ summary: 'Batalkan request' })
  @Patch(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.cancel(user.sub, id);
  }

  @ApiOperation({ summary: 'Penawaran yang masuk untuk request saya' })
  @Get(':id/offers')
  offers(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.listOffers(user.sub, id);
  }

  @ApiOperation({ summary: 'Setujui satu penawaran (otomatis membuat Trip Custom)' })
  @Post(':id/offers/:offerId/accept')
  @HttpCode(200)
  accept(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('offerId', ParseUUIDPipe) offerId: string,
  ) {
    return this.service.acceptOffer(user.sub, id, offerId);
  }
}

// ===================== BIRO =====================
@ApiTags('Request Trip')
@ApiBearerAuth()
@Controller('bureaus/me')
@UseGuards(AuthGuard, RolesGuard, VerifiedBureauGuard)
@Roles(UserRole.BIRO)
export class BureauTripRequestsController {
  constructor(private readonly service: TripRequestsService) {}

  @ApiOperation({ summary: 'Request trip terbuka dari Wisatawan' })
  @Get('trip-requests')
  list(@CurrentUser() user: JwtPayload, @Query() query: TripRequestQueryDto) {
    return this.service.listOpenForBureau(query, user.sub);
  }

  @ApiOperation({ summary: 'Penawaran saya' })
  @Get('offers')
  mine(@CurrentUser() user: JwtPayload, @Query() query: TripRequestQueryDto) {
    return this.service.listMyOffers(user.sub, query);
  }

  @ApiOperation({ summary: 'Kirim penawaran untuk sebuah request (satu Biro satu penawaran)' })
  @Post('trip-requests/:requestId/offers')
  createOffer(
    @CurrentUser() user: JwtPayload,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body() dto: CreateOfferDto,
  ) {
    return this.service.createOffer(user.sub, requestId, dto);
  }

  @ApiOperation({ summary: 'Revisi sebagian isi penawaran (maksimal 3 kali)' })
  @Patch('offers/:offerId')
  update(@CurrentUser() user: JwtPayload, @Param('offerId', ParseUUIDPipe) offerId: string, @Body() dto: UpdateOfferDto) {
    return this.service.updateOffer(user.sub, offerId, dto);
  }

  @ApiOperation({ summary: 'Unggah / ganti gambar rundown (jadwal perjalanan) pada penawaran' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } })
  @Post('offers/:offerId/rundown')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  uploadRundown(
    @CurrentUser() user: JwtPayload,
    @Param('offerId', ParseUUIDPipe) offerId: string,
    @UploadedFile() file?: UploadedDocument,
  ) {
    return this.service.uploadRundown(user.sub, offerId, file);
  }

  @ApiOperation({ summary: 'Hapus gambar rundown dari penawaran' })
  @Delete('offers/:offerId/rundown')
  @HttpCode(200)
  deleteRundown(@CurrentUser() user: JwtPayload, @Param('offerId', ParseUUIDPipe) offerId: string) {
    return this.service.deleteRundown(user.sub, offerId);
  }

  @ApiOperation({ summary: 'Tarik penawaran' })
  @Patch('offers/:offerId/withdraw')
  @HttpCode(200)
  withdraw(@CurrentUser() user: JwtPayload, @Param('offerId', ParseUUIDPipe) offerId: string) {
    return this.service.withdrawOffer(user.sub, offerId);
  }
}

// ===================== BUKA GAMBAR RUNDOWN =====================
// Terpisah dari controller Biro karena yang boleh membuka juga Wisatawan pemilik request dan Admin.
@ApiTags('Request Trip')
@ApiBearerAuth()
@Controller('offers')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.WISATAWAN, UserRole.BIRO, UserRole.ADMIN)
export class OfferRundownController {
  constructor(private readonly service: TripRequestsService) {}

  @ApiOperation({ summary: 'Buka gambar rundown sebuah penawaran' })
  @Header('Cache-Control', 'private, no-cache')
  @Get(':offerId/rundown')
  async rundown(@CurrentUser() user: JwtPayload, @Param('offerId', ParseUUIDPipe) offerId: string) {
    const file = await this.service.getRundownFile(user, offerId);
    return new StreamableFile(createReadStream(file.absolutePath), { type: file.mime });
  }
}
