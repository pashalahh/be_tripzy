import { Controller, Get, Param, ParseUUIDPipe, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service.js';
import { NotificationQueryDto } from './dto/notification-query.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

// Notifikasi dalam aplikasi untuk Wisatawan dan Biro (milik sendiri saja)
@ApiTags('Notifikasi')
@ApiBearerAuth()
@Controller('notifications')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.WISATAWAN, UserRole.BIRO)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @ApiOperation({ summary: 'Notifikasi saya (terbaru di atas)' })
  @Get()
  findMine(@CurrentUser() user: JwtPayload, @Query() query: NotificationQueryDto) {
    return this.notificationsService.findMine(user.sub, query);
  }

  // Rute statis (unread-count, read-all) ditulis SEBELUM rute berparameter (:id)
  @ApiOperation({ summary: 'Jumlah notifikasi belum dibaca' })
  @Get('unread-count')
  countUnread(@CurrentUser() user: JwtPayload) {
    return this.notificationsService.countUnread(user.sub);
  }

  @ApiOperation({ summary: 'Tandai semua notifikasi sudah dibaca' })
  @Patch('read-all')
  markAllAsRead(@CurrentUser() user: JwtPayload) {
    return this.notificationsService.markAllAsRead(user.sub);
  }

  @ApiOperation({ summary: 'Tandai satu notifikasi sudah dibaca' })
  @Patch(':id/read')
  markAsRead(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.notificationsService.markAsRead(id, user.sub);
  }
}
