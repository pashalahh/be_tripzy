import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { VehicleTypesService } from './vehicle-types.service.js';
import { CreateVehicleTypeDto } from './dto/create-vehicle-type.dto.js';
import { UpdateVehicleTypeDto } from './dto/update-vehicle-type.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { UserRole } from '../user/enums/user-role.enum.js';

@ApiTags('Master Data: Kendaraan')
@ApiBearerAuth()
@Controller('vehicle-types')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
export class VehicleTypesController {
  constructor(private readonly vehicleTypesService: VehicleTypesService) {}

  // menampilkan data
  @Get()
  findAll() {
    return this.vehicleTypesService.findAll();
  }

  // menyimpan data
  @RequirePermissions('master.manage')
  @Post()
  @Roles(UserRole.ADMIN)
  simpanData(@Body() createVehicleTypeDto: CreateVehicleTypeDto) {
    return this.vehicleTypesService.simpanData(createVehicleTypeDto);
  }

  // Menampilkan data berdasarkan id
  @Get(':id')
  show(@Param('id', ParseUUIDPipe) id: string) {
    return this.vehicleTypesService.findOne(id);
  }

  // mengupdate data
  @RequirePermissions('master.manage')
  @Patch(':id')
  @Roles(UserRole.ADMIN)
  updateData(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateVehicleTypeDto: UpdateVehicleTypeDto,
  ) {
    return this.vehicleTypesService.updateData(id, updateVehicleTypeDto);
  }

  // menghapus data
  @RequirePermissions('master.manage')
  @Delete(':id')
  @Roles(UserRole.ADMIN)
  hapusData(@Param('id', ParseUUIDPipe) id: string) {
    return this.vehicleTypesService.hapusData(id);
  }
}
