import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { createReadStream } from 'fs';
import { BureauDocumentsService } from './bureau-documents.service.js';
import { UploadBureauDocumentDto } from './dto/upload-bureau-document.dto.js';
import type { UploadedDocument } from './interfaces/uploaded-document.interface.js';
import { AuthGuard } from '../auth/guards/auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { MAX_UPLOAD_BYTES } from '../common/constants/security.constant.js';

// Dokumen verifikasi Biro (NIB, NPWP, KTP penanggung jawab, SIUP, lainnya)
@ApiTags('Biro: Dokumen Verifikasi')
@ApiBearerAuth()
@Controller('bureaus')
@UseGuards(AuthGuard, RolesGuard)
export class BureauDocumentsController {
  constructor(private readonly documentsService: BureauDocumentsService) {}

  // Daftar dokumen milik Biro yang login
  @ApiOperation({ summary: 'Daftar dokumen verifikasi milik saya' })
  @Get('me/documents')
  @Roles(UserRole.BIRO)
  list(@CurrentUser() user: JwtPayload) {
    return this.documentsService.list(user.sub);
  }

  // Unggah dokumen (multipart/form-data: field "file" + field "docType")
  // File ditahan di memori (maks. 5 MB), diperiksa isinya, baru ditulis ke folder privat.
  @ApiOperation({ summary: 'Unggah dokumen (PDF/JPG/PNG, maks 5 MB). Unggahan pertama mengubah status jadi PENDING' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'docType'],
      properties: {
        file: { type: 'string', format: 'binary' },
        docType: { type: 'string', enum: ['NIB', 'NPWP', 'KTP_PJ', 'SIUP', 'LAINNYA'] },
      },
    },
  })
  @Post('me/documents')
  @Roles(UserRole.BIRO)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }),
  )
  upload(
    @CurrentUser() user: JwtPayload,
    @Body() dto: UploadBureauDocumentDto,
    @UploadedFile() file?: UploadedDocument,
  ) {
    return this.documentsService.upload(user.sub, dto.docType, file);
  }

  @ApiOperation({ summary: 'Hapus dokumen (hanya jika belum VERIFIED)' })
  @Delete('me/documents/:documentId')
  @Roles(UserRole.BIRO)
  remove(
    @CurrentUser() user: JwtPayload,
    @Param('documentId', ParseUUIDPipe) documentId: string,
  ) {
    return this.documentsService.remove(user.sub, documentId);
  }

  // Membuka file dokumen: hanya Biro pemilik dan Admin
  @ApiOperation({ summary: 'Buka file dokumen (Biro pemilik atau Admin)' })
  @Get('documents/:id/file')
  @Roles(UserRole.BIRO, UserRole.ADMIN)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', 'sandbox')
  async download(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    const file = await this.documentsService.getFileForDownload(id, user);

    return new StreamableFile(createReadStream(file.absolutePath), {
      type: file.mime,
      disposition: `inline; filename="${file.downloadName}"`,
    });
  }
}
