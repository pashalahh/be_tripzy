import { Body, Controller, Delete, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserService } from './user.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { DeleteAccountDto } from './dto/delete-account.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';

// Profil milik user yang sedang login (semua role: WISATAWAN, BIRO, ADMIN)
@ApiTags('Profil Saya')
@ApiBearerAuth()
@Controller('users/me')
@UseGuards(AuthGuard)
export class ProfileController {
  constructor(private readonly userService: UserService) {}

  // Lihat profil saya
  @ApiOperation({ summary: 'Lihat profil saya' })
  @Get()
  show(@CurrentUser() user: JwtPayload) {
    return this.userService.findOne(user.sub);
  }

  // Lengkapi / ubah profil saya
  @ApiOperation({ summary: 'Lengkapi / ubah profil saya' })
  @Patch()
  updateData(@CurrentUser() user: JwtPayload, @Body() updateProfileDto: UpdateProfileDto) {
    return this.userService.updateProfile(user.sub, updateProfileDto);
  }

  // Hapus akun sendiri. Body: { "password": "..." } sebagai konfirmasi.
  @ApiOperation({ summary: 'Hapus akun saya (butuh password)' })
  @Delete()
  deleteAccount(@CurrentUser() user: JwtPayload, @Body() dto: DeleteAccountDto) {
    return this.userService.deleteOwnAccount(user.sub, dto.password);
  }
}
