import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ChatService } from './chat.service.js';
import { ChatGateway } from './chat.gateway.js';
import { MessageQueryDto, SendMessageDto, StartConversationDto } from './dto/chat.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';

@ApiTags('Chat Wisatawan-Biro')
@ApiBearerAuth()
@Controller('conversations')
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.WISATAWAN, UserRole.BIRO)
export class ChatController {
  constructor(
    private readonly chatService: ChatService,
    private readonly chatGateway: ChatGateway,
  ) {}

  // Hanya Wisatawan yang memulai percakapan (Kamus Data tabel 25)
  @ApiOperation({ summary: 'Mulai (atau buka lagi) percakapan dengan sebuah Biro' })
  @Post()
  @Roles(UserRole.WISATAWAN)
  start(@CurrentUser() user: JwtPayload, @Body() dto: StartConversationDto) {
    return this.chatService.start(user.sub, dto);
  }

  @ApiOperation({ summary: 'Daftar percakapan saya (terbaru di atas) + jumlah belum dibaca' })
  @Get()
  list(@CurrentUser() user: JwtPayload, @Query() query: PaginationQueryDto) {
    return this.chatService.listMine(user.sub, query);
  }

  // Rute statis di atas rute berparameter
  @ApiOperation({ summary: 'Total pesan chat belum dibaca (titik merah)' })
  @Get('unread-count')
  unread(@CurrentUser() user: JwtPayload) {
    return this.chatService.countUnread(user.sub);
  }

  @ApiOperation({ summary: 'Isi percakapan (kursor ?before= untuk pesan lebih lama)' })
  @Get(':id/messages')
  messages(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Query() query: MessageQueryDto) {
    return this.chatService.listMessages(user.sub, id, query);
  }

  // Maksimal 30 pesan per menit per pengguna (anti-spam)
  @ApiOperation({ summary: 'Kirim pesan' })
  @Post(':id/messages')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async send(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SendMessageDto) {
    // Lewat gateway agar pesan dari REST juga langsung dikirim real-time (message:new) ke lawan bicara
    const message = await this.chatGateway.deliver(user.sub, id, dto);
    return { id: message.id, kind: message.kind, body: message.body, createdAt: message.createdAt };
  }

  @ApiOperation({ summary: 'Tandai percakapan sudah dibaca' })
  @Patch(':id/read')
  @HttpCode(200)
  read(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.chatService.markRead(user.sub, id);
  }
}
