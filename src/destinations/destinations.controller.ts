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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DestinationsService } from './destinations.service.js';
import { CreateDestinationDto } from './dto/create-destination.dto.js';
import { UpdateDestinationDto } from './dto/update-destination.dto.js';
import { DestinationQueryDto } from './dto/destination-query.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { UserRole } from '../user/enums/user-role.enum.js';

@ApiTags('Master Data: Destinasi')
@ApiBearerAuth()
@Controller('destinations')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
export class DestinationsController {
  constructor(private readonly destinationsService: DestinationsService) {}

  // Mengambil daftar destinasi (opsional difilter per provinsi)
  @ApiOperation({ summary: 'Daftar destinasi (opsional filter ?province=Bali)' })
  @Get()
  findAll(@Query() query: DestinationQueryDto) {
    return this.destinationsService.findAll(query.province);
  }

  // Menambahkan destinasi baru (khusus Admin)
  @ApiOperation({ summary: 'Tambah destinasi baru' })
  @RequirePermissions('master.manage')
  @Post()
  @Roles(UserRole.ADMIN)
  simpanData(@Body() createDestinationDto: CreateDestinationDto) {
    return this.destinationsService.simpanData(createDestinationDto);
  }

  // Mengambil detail satu destinasi berdasarkan UUID
  @ApiOperation({ summary: 'Detail destinasi berdasarkan ID' })
  @Get(':id')
  show(@Param('id', ParseUUIDPipe) id: string) {
    return this.destinationsService.findOne(id);
  }

  // Memperbarui sebagian/seluruh data destinasi (khusus Admin)
  @ApiOperation({ summary: 'Perbarui data destinasi' })
  @RequirePermissions('master.manage')
  @Patch(':id')
  @Roles(UserRole.ADMIN)
  updateData(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateDestinationDto: UpdateDestinationDto,
  ) {
    return this.destinationsService.updateData(id, updateDestinationDto);
  }

  // Melakukan soft-delete destinasi jika tidak dipakai trip aktif (khusus Admin)
  @ApiOperation({ summary: 'Hapus destinasi (soft delete)' })
  @RequirePermissions('master.manage')
  @Delete(':id')
  @Roles(UserRole.ADMIN)
  hapusData(@Param('id', ParseUUIDPipe) id: string) {
    return this.destinationsService.hapusData(id);
  }
}