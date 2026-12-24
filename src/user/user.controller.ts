import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { UserService } from './user.service.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UserQueryDto } from './dto/user-query.dto.js';
import { UserRole } from './enums/user-role.enum.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';

// Seluruh endpoint /users hanya boleh diakses ADMIN.
// Penamaan disamakan dengan /users/me (sebelumnya /user). ProfileController didaftarkan
// LEBIH DULU di UserModule supaya "me" tidak dibaca sebagai :id.
@ApiTags('Admin: Kelola User')
@ApiBearerAuth()
@Controller('users')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Roles(UserRole.ADMIN)
export class UserController {
  constructor(private readonly userService: UserService) {}

  // 201 Created
  @RequirePermissions('user.create')
  @Post()
  create(@Body() createUserDto: CreateUserDto) {
    return this.userService.createByAdmin(createUserDto);
  }

  // Contoh: GET /users?role=BIRO&search=rani&page=1&limit=10
  @RequirePermissions('user.read')
  @Get()
  findAll(@Query() query: UserQueryDto) {
    return this.userService.findAll(query);
  }

  @RequirePermissions('user.read')

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.userService.findOne(id);
  }

  @RequirePermissions('user.update')

  @Patch(':id')
  update(
    @CurrentUser() admin: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateUserDto: UpdateUserDto,
  ) {
    return this.userService.update(id, updateUserDto, admin.sub);
  }

  @RequirePermissions('user.delete')

  @Delete(':id')
  delete(@CurrentUser() admin: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.userService.delete(id, admin.sub);
  }
}
