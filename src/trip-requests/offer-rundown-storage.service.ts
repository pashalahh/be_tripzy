import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import { isAbsolute, join, relative, resolve } from 'path';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { MAX_UPLOAD_BYTES } from '../common/constants/security.constant.js';
import { detectFileType } from '../common/utils/file-type.util.js';
import { compressImageBuffer } from '../common/utils/image-compress.util.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

export interface PreparedRundown {
  buffer: Buffer;
  ext: 'jpg' | 'png' | 'webp';
  mime: string;
}

@Injectable()
export class OfferRundownStorageService {
  private readonly logger = new Logger(OfferRundownStorageService.name);

  constructor(private readonly config: ConfigService) {}

  private get baseDir(): string {
    return resolve(this.config.get<string>('UPLOAD_PRIVATE_DIR') ?? './storage/private');
  }

  private get dir(): string {
    return resolve(this.baseDir, 'offers');
  }

  prepare(file?: UploadedDocument): PreparedRundown {
    const bad = (message: string, status = HttpStatus.BAD_REQUEST, code = ErrorCode.VALIDATION_ERROR) =>
      new AppException(status, code, message);

    if (!file?.buffer?.length) throw bad('Gambar rundown wajib diunggah (field "file")');
    if (file.size > MAX_UPLOAD_BYTES) {
      throw bad('Ukuran gambar maksimal 5 MB', HttpStatus.PAYLOAD_TOO_LARGE, ErrorCode.FILE_TOO_LARGE);
    }

    const type = detectFileType(file.buffer);
    if (!type || type.ext === 'pdf') throw bad('Rundown harus berupa gambar JPG atau PNG');
    return { buffer: file.buffer, ext: type.ext, mime: type.mime };
  }

  // Kompresi dilakukan SEBELUM transaksi DB agar tidak menahan lock/koneksi
  async compress(rundown: PreparedRundown): Promise<PreparedRundown> {
    const processed = await compressImageBuffer(rundown.buffer, rundown.mime, {
      maxWidth: 1600,
      maxHeight: 1600,
      quality: 82,
    });
    return {
      buffer: processed.buffer,
      ext: processed.ext as PreparedRundown['ext'],
      mime: processed.mimeType,
    };
  }

  async save(offerId: string, rundown: PreparedRundown): Promise<string> {
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    const fileName = `${offerId}-${randomBytes(8).toString('hex')}.${rundown.ext}`;
    await fs.writeFile(join(this.dir, fileName), rundown.buffer, { mode: 0o600 });
    return `offers/${fileName}`;
  }

  async remove(relativePath: string | null): Promise<void> {
    if (!relativePath) return;
    try {
      await fs.unlink(this.absolutePath(relativePath));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(`Gagal menghapus ${relativePath}: ${(error as Error).message}`);
      }
    }
  }

  // Anti path-traversal yang benar: pakai path.relative(), bukan startsWith(base) tanpa pemisah
  absolutePath(relativePath: string): string {
    const full = resolve(this.baseDir, relativePath);
    const rel = relative(this.baseDir, full);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'File tidak ditemukan');
    }
    return full;
  }

  async resolveReadableFile(relativePath: string): Promise<{ absolutePath: string; mime: string }> {
    const absolutePath = this.absolutePath(relativePath);
    try {
      await fs.access(absolutePath);
    } catch {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'File rundown tidak ditemukan di server');
    }
    return { absolutePath, mime: this.mimeOf(relativePath) };
  }

  mimeOf(relativePath: string): string {
    if (relativePath.endsWith('.webp')) return 'image/webp';
    if (relativePath.endsWith('.png')) return 'image/png';
    return 'image/jpeg';
  }
}