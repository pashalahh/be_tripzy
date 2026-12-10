import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RatingsService } from './ratings.service.js';
import { AdminRatingQueryDto } from './dto/admin-rating-query.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { UserRole } from '../user/enums/user-role.enum.js';

@ApiTags('Admin: Moderasi Rating')
@ApiBearerAuth()
@Controller('admin/ratings')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Roles(UserRole.ADMIN)
@RequirePermissions('rating.moderate')
export class AdminRatingsController {
  constructor(private readonly ratingsService: RatingsService) {}

  @ApiOperation({ summary: 'Semua ulasan. Antrean moderasi: ?isHidden=true atau ?maxScore=2' })
  @Get()
  list(@Query() query: AdminRatingQueryDto) {
    return this.ratingsService.adminList(query);
  }

  @ApiOperation({ summary: 'Sembunyikan ulasan' })
  @Patch(':id/hide')
  @HttpCode(200)
  hide(@Param('id', ParseUUIDPipe) id: string) {
    return this.ratingsService.setHidden(id, true);
  }

  @ApiOperation({ summary: 'Tampilkan kembali ulasan' })
  @Patch(':id/unhide')
  @HttpCode(200)
  unhide(@Param('id', ParseUUIDPipe) id: string) {
    return this.ratingsService.setHidden(id, false);
  }
}
