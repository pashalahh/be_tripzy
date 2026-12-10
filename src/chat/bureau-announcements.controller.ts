import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ChatService } from './chat.service.js';
import { SendMessageDto } from './dto/chat.dto.js';
import { VerifiedBureauGuard } from '../bureaus/guards/verified-bureau.guard.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

@ApiTags('Chat Wisatawan-Biro')
@ApiBearerAuth()
@Controller('bureaus/me/trips')
@UseGuards(AuthGuard, RolesGuard, VerifiedBureauGuard)
@Roles(UserRole.BIRO)
export class BureauAnnouncementsController {
  constructor(private readonly chatService: ChatService) {}

  @ApiOperation({ summary: 'Kirim pengumuman ke semua peserta (yang sudah membayar) sebuah trip' })
  @Post(':tripId/announcements')
  @HttpCode(201)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  announce(@CurrentUser() user: JwtPayload, @Param('tripId', ParseUUIDPipe) tripId: string, @Body() dto: SendMessageDto) {
    return this.chatService.announce(user.sub, tripId, dto);
  }
}
