import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { createReadStream } from 'fs';
import { UserAvatarService } from './avatar.service.js';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { MAX_AVATAR_BYTES } from '../common/constants/security.constant.js';

// Foto profil: semua role yang sudah login.
// URUTAN rute penting: "me/avatar" harus sebelum ":id/avatar".
@ApiTags('Foto Profil')
@ApiBearerAuth()
@Controller('users')
@UseGuards(AuthGuard)
export class AvatarController {
  constructor(private readonly avatarService: UserAvatarService) {}

  @ApiOperation({ summary: 'Unggah / ganti foto profil saya (JPG atau PNG, maks 2 MB)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @Patch('me/avatar')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_AVATAR_BYTES, files: 1 } }))
  upload(@CurrentUser() user: JwtPayload, @UploadedFile() file?: UploadedDocument) {
    return this.avatarService.upload(user.sub, file);
  }

  @ApiOperation({ summary: 'Hapus foto profil saya' })
  @Delete('me/avatar')
  remove(@CurrentUser() user: JwtPayload) {
    return this.avatarService.remove(user.sub);
  }

  @ApiOperation({ summary: 'Lihat foto profil saya (file gambar)' })
  @Get('me/avatar')
  @Header('Cache-Control', 'private, no-cache')
  async showMine(@CurrentUser() user: JwtPayload) {
    return await this.stream(user.sub);
  }

  @ApiOperation({ summary: 'Lihat foto profil user lain (file gambar)' })
  @Get(':id/avatar')
  @Header('Cache-Control', 'private, no-cache')
  async show(@Param('id', ParseUUIDPipe) id: string) {
    return await this.stream(id);
  }

  private async stream(userId: string) {
    const file = await this.avatarService.getFile(userId);
    return new StreamableFile(createReadStream(file.absolutePath), { type: file.mime });
  }
}
