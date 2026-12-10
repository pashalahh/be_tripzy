import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { BureausService } from './bureaus.service.js';
import { UpdateBureauDto } from './dto/update-bureau.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

// Profil perusahaan milik biro yang sedang login. Hanya role BIRO.
@ApiTags('Biro: Profil')
@ApiBearerAuth()
@Controller('bureaus/me')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.BIRO)
export class BureausController {
  constructor(private readonly bureausService: BureausService) {}

  // Profil biro saya & status verifikasi
  @Get()
  show(@CurrentUser() user: JwtPayload) {
    return this.bureausService.findMyProfile(user.sub);
  }

  // Lengkapi (pertama kali) / ubah profil biro
  @Patch()
  updateData(@CurrentUser() user: JwtPayload, @Body() updateBureauDto: UpdateBureauDto) {
    return this.bureausService.saveMyProfile(user.sub, updateBureauDto);
  }
}
