import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ChatbotService } from './chatbot.service.js';
import { LensService, MAX_LENS_BYTES } from './lens.service.js';
import { ChatbotMessageDto } from './dto/ai.dto.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';

@ApiTags('AI: Chatbot & Lens')
@ApiBearerAuth()
@Controller()
@UseGuards(AuthGuard, RolesGuard)
@Roles(UserRole.WISATAWAN)
export class AiController {
  constructor(
    private readonly chatbot: ChatbotService,
    private readonly lens: LensService,
  ) {}

  @ApiOperation({ summary: 'Kirim pesan ke chatbot AI (tanpa sessionId = percakapan baru)' })
  @Post('chatbot/messages')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  message(@CurrentUser() user: JwtPayload, @Body() dto: ChatbotMessageDto) {
    return this.chatbot.message(user.sub, dto);
  }

  @ApiOperation({ summary: 'Riwayat satu sesi chatbot' })
  @Get('chatbot/sessions/:sessionId/messages')
  history(@CurrentUser() user: JwtPayload, @Param('sessionId', ParseUUIDPipe) sessionId: string) {
    return this.chatbot.history(user.sub, sessionId);
  }

  @ApiOperation({ summary: 'Lens: tebak destinasi dari foto' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['image'], properties: { image: { type: 'string', format: 'binary' } } } })
  @Post('lens/predict')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: MAX_LENS_BYTES, files: 1 } }))
  predict(@UploadedFile() file?: UploadedDocument) {
    return this.lens.predict(file);
  }
}
