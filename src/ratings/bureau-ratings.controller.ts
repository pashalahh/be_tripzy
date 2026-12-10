import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RatingsService } from './ratings.service.js';
import { ReplyRatingDto } from './dto/reply-rating.dto.js';
import { BureausService } from '../bureaus/bureaus.service.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { PermissionsGuard } from '../rbac/permissions.guard.js';
import { RequirePermissions } from '../rbac/require-permissions.decorator.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

@ApiTags('Rating')
@ApiBearerAuth()
@Controller('bureaus/me/ratings')
@UseGuards(AuthGuard, RolesGuard, PermissionsGuard)
@Roles(UserRole.BIRO)
export class BureauRatingsController {
  constructor(
    private readonly ratingsService: RatingsService,
    private readonly bureausService: BureausService,
  ) {}

  @ApiOperation({ summary: 'Ulasan untuk semua trip milik Biro saya' })
  @Get()
  async list(@CurrentUser() user: JwtPayload, @Query() query: PaginationQueryDto) {
    return this.ratingsService.listForBureau(await this.bureauId(user), query);
  }

  // PATCH: membuat balasan baru atau mengubah balasan yang sudah ada
  @ApiOperation({ summary: 'Balas (atau ubah balasan) sebuah ulasan' })
  @RequirePermissions('rating.reply')
  @Patch(':id/reply')
  @HttpCode(200)
  reply(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplyRatingDto) {
    return this.ratingsService.reply(user, id, dto.reply);
  }

  @ApiOperation({ summary: 'Hapus balasan ulasan' })
  @RequirePermissions('rating.reply')
  @Delete(':id/reply')
  @HttpCode(200)
  removeReply(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.ratingsService.removeReply(user, id);
  }

  private async bureauId(user: JwtPayload): Promise<string> {
    const bureau = await this.bureausService.findByUserId(user.sub);
    if (!bureau) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Profil Biro tidak ditemukan');
    return bureau.id;
  }
}
