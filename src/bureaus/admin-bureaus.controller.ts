import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminBureausService } from './admin-bureaus.service.js';
import { BureauQueryDto } from './dto/bureau-query.dto.js';
import { VerifyBureauDto } from './dto/verify-bureau.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

// Verifikasi Biro: hanya ADMIN
@ApiTags('Admin: Verifikasi Biro')
@ApiBearerAuth()
@Controller('admin/bureaus')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Roles(UserRole.ADMIN)
@RequirePermissions('bureau.verify')
export class AdminBureausController {
  constructor(private readonly adminBureausService: AdminBureausService) {}

  // Contoh antrean verifikasi: GET /admin/bureaus?status=PENDING
  @ApiOperation({ summary: 'Daftar Biro (filter status, cari nama/email, paginasi)' })
  @Get()
  findAll(@Query() query: BureauQueryDto) {
    return this.adminBureausService.findAll(query);
  }

  @ApiOperation({ summary: 'Detail Biro beserta dokumennya' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminBureausService.findOne(id);
  }

  // Body: { "status": "VERIFIED" } atau { "status": "REJECTED", "note": "NPWP buram" }
  @ApiOperation({ summary: 'Setujui (VERIFIED) atau tolak (REJECTED, wajib catatan) Biro berstatus PENDING' })
  @Patch(':id/verification')
  verify(
    @CurrentUser() admin: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyBureauDto,
  ) {
    return this.adminBureausService.verify(id, admin.sub, dto);
  }
}
