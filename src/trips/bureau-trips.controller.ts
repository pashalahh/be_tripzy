import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BureauTripsService } from './bureau-trips.service.js';
import { CreateTripDto } from './dto/create-trip.dto.js';
import { CreateTripFormDto } from './dto/create-trip-form.dto.js';
import { UpdateTripDto } from './dto/update-trip.dto.js';
import { BureauTripQueryDto } from './dto/bureau-trip-query.dto.js';
import { UploadTripImagesDto } from './dto/upload-trip-images.dto.js';
import { UpdateTripImageDto } from './dto/update-trip-image.dto.js';
import type { TripUploadFiles } from './interfaces/trip-upload-files.interface.js';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { VerifiedBureauGuard } from '../bureaus/guards/verified-bureau.guard.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { MAX_UPLOAD_BYTES } from '../common/constants/security.constant.js';
import { parseJsonDto } from '../common/utils/parse-json-dto.util.js';

// Trip milik BIRO. Membaca: semua Biro. Mengubah: HANYA Biro berstatus VERIFIED (VerifiedBureauGuard, BR-07).
@ApiTags('Biro: Trip')
@ApiBearerAuth()
@Controller('bureaus/me/trips')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.BIRO)
export class BureauTripsController {
  constructor(private readonly bureauTripsService: BureauTripsService) {}

  @ApiOperation({ summary: 'Daftar trip milik saya (filter status, cari, paginasi)' })
  @Get()
  findMine(@CurrentUser() user: JwtPayload, @Query() query: BureauTripQueryDto) {
    return this.bureauTripsService.findMine(user.sub, query);
  }

  @ApiOperation({ summary: 'Detail trip milik saya (termasuk DRAFT dan alasan jika disembunyikan Admin)' })
  @Get(':id')
  findMineOne(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.bureauTripsService.findMineOne(user.sub, id);
  }

  // multipart/form-data: field "data" = JSON isi trip, field-file = foto
  @ApiOperation({
    summary: 'Buat trip (status DRAFT atau PUBLISHED) beserta foto. Hanya Biro VERIFIED',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['data'],
      properties: {
        data: { type: 'string', description: 'Isi trip dalam JSON (lihat CreateTripDto)' },
        gallery: { type: 'array', items: { type: 'string', format: 'binary' } },
        rundown: { type: 'array', items: { type: 'string', format: 'binary' } },
        vehicle: { type: 'array', items: { type: 'string', format: 'binary' } },
        accommodation: { type: 'array', items: { type: 'string', format: 'binary' } },
      },
    },
  })
  @Post()
  @UseGuards(VerifiedBureauGuard)
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'gallery', maxCount: 10 },
        { name: 'rundown', maxCount: 3 },
        { name: 'vehicle', maxCount: 5 },
        { name: 'accommodation', maxCount: 5 },
      ],
      { limits: { fileSize: MAX_UPLOAD_BYTES, files: 23 } },
    ),
  )
  create(
    @CurrentUser() user: JwtPayload,
    @Body() form: CreateTripFormDto,
    @UploadedFiles() files?: TripUploadFiles,
  ) {
    const dto = parseJsonDto(CreateTripDto, form.data);
    return this.bureauTripsService.create(user.sub, dto, files ?? {});
  }

  @ApiOperation({ summary: 'Ubah trip (sebagian). Hanya Biro VERIFIED' })
  @Patch(':id')
  @UseGuards(VerifiedBureauGuard)
  update(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTripDto,
  ) {
    return this.bureauTripsService.update(user.sub, id, dto);
  }

  @ApiOperation({ summary: 'Terbitkan trip DRAFT' })
  @Patch(':id/publish')
  @UseGuards(VerifiedBureauGuard)
  publish(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.bureauTripsService.publish(user.sub, id);
  }

  @ApiOperation({ summary: 'Tutup pendaftaran (PUBLISHED -> CLOSED)' })
  @Patch(':id/close')
  @UseGuards(VerifiedBureauGuard)
  close(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.bureauTripsService.close(user.sub, id);
  }

  @ApiOperation({ summary: 'Batalkan trip' })
  @Patch(':id/cancel')
  @UseGuards(VerifiedBureauGuard)
  cancel(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.bureauTripsService.cancel(user.sub, id);
  }

  @ApiOperation({ summary: 'Tambah foto ke trip (JPG/PNG, maks 5 MB per file)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['imageType', 'files'],
      properties: {
        imageType: { type: 'string', enum: ['GALLERY', 'RUNDOWN', 'VEHICLE', 'ACCOMMODATION'] },
        files: { type: 'array', items: { type: 'string', format: 'binary' } },
      },
    },
  })
  @Post(':id/images')
  @UseGuards(VerifiedBureauGuard)
  @UseInterceptors(FilesInterceptor('files', 10, { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  addImages(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UploadTripImagesDto,
    @UploadedFiles() files?: UploadedDocument[],
  ) {
    return this.bureauTripsService.addImages(user.sub, id, dto, files ?? []);
  }

  @ApiOperation({ summary: 'Jadikan foto sebagai sampul dan/atau ubah urutan' })
  @Patch(':id/images/:imageId')
  @UseGuards(VerifiedBureauGuard)
  updateImage(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Body() dto: UpdateTripImageDto,
  ) {
    return this.bureauTripsService.updateImage(user.sub, id, imageId, dto);
  }

  @ApiOperation({ summary: 'Hapus foto' })
  @Delete(':id/images/:imageId')
  @UseGuards(VerifiedBureauGuard)
  removeImage(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.bureauTripsService.removeImage(user.sub, id, imageId);
  }
}
