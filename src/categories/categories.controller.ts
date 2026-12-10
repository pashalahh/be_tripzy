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
import { CategoriesService } from './categories.service.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { UserRole } from '../user/enums/user-role.enum.js';

// Lihat data (GET): semua user yang sudah login (untuk dropdown)
// Tambah / ubah / hapus: hanya ADMIN
@ApiTags('Master Data: Kategori')
@ApiBearerAuth()
@Controller('categories')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  // menampilkan data
  @Get()
  findAll() {
    return this.categoriesService.findAll();
  }

  // menyimpan data
  @RequirePermissions('master.manage')
  @Post()
  @Roles(UserRole.ADMIN)
  simpanData(@Body() createCategoryDto: CreateCategoryDto) {
    return this.categoriesService.simpanData(createCategoryDto);
  }

  // Menampilkan data berdasarkan id
  @Get(':id')
  show(@Param('id', ParseUUIDPipe) id: string) {
    return this.categoriesService.findOne(id);
  }

  // mengupdate data
  @RequirePermissions('master.manage')
  @Patch(':id')
  @Roles(UserRole.ADMIN)
  updateData(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateCategoryDto: UpdateCategoryDto,
  ) {
    return this.categoriesService.updateData(id, updateCategoryDto);
  }

  // menghapus data
  @RequirePermissions('master.manage')
  @Delete(':id')
  @Roles(UserRole.ADMIN)
  hapusData(@Param('id', ParseUUIDPipe) id: string) {
    return this.categoriesService.hapusData(id);
  }
}
