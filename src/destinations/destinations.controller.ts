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
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { DestinationsService } from './destinations.service.js';
import { CreateDestinationDto } from './dto/create-destination.dto.js';
import { UpdateDestinationDto } from './dto/update-destination.dto.js';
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

  // menampilkan data. Contoh filter: GET /destinations?province=Bali
  @Get()
  findAll(@Query('province') province?: string) {
    return this.destinationsService.findAll(province);
  }

  // menyimpan data
  @RequirePermissions('master.manage')
  @Post()
  @Roles(UserRole.ADMIN)
  simpanData(@Body() createDestinationDto: CreateDestinationDto) {
    return this.destinationsService.simpanData(createDestinationDto);
  }

  // Menampilkan data berdasarkan id
  @Get(':id')
  show(@Param('id', ParseUUIDPipe) id: string) {
    return this.destinationsService.findOne(id);
  }

  // mengupdate data
  @RequirePermissions('master.manage')
  @Patch(':id')
  @Roles(UserRole.ADMIN)
  updateData(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateDestinationDto: UpdateDestinationDto,
  ) {
    return this.destinationsService.updateData(id, updateDestinationDto);
  }

  // menghapus data
  @RequirePermissions('master.manage')
  @Delete(':id')
  @Roles(UserRole.ADMIN)
  hapusData(@Param('id', ParseUUIDPipe) id: string) {
    return this.destinationsService.hapusData(id);
  }
}
