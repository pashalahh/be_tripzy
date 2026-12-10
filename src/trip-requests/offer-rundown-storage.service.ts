import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import { join, resolve } from 'path';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { MAX_UPLOAD_BYTES } from '../common/constants/security.constant.js';
import { detectFileType } from '../common/utils/file-type.util.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

export interface PreparedRundown {
  buffer: Buffer;
  ext: 'jpg' | 'png';
  mime: string;
}

// Gambar rundown (jadwal perjalanan per hari/jam dalam bentuk gambar) yang dilampirkan Biro pada penawarannya.
// Disimpan di folder PRIVAT: hanya bisa dibuka lewat endpoint yang memeriksa hak akses.
@Injectable()
export class OfferRundownStorageService {
  private readonly logger = new Logger(OfferRundownStorageService.name);

  constructor(private readonly config: ConfigService) {}

  private get dir(): string {
    return resolve(this.config.get<string>('UPLOAD_PRIVATE_DIR') ?? './storage/private', 'offers');
  }

  // Periksa dulu di memori (jenis file dibaca dari ISI-nya, bukan dari nama/ekstensi kiriman client)
  prepare(file?: UploadedDocument): PreparedRundown {
    const bad = (message: string, status = HttpStatus.BAD_REQUEST, code = ErrorCode.VALIDATION_ERROR) =>
      new AppException(status, code, message);

    if (!file?.buffer?.length) throw bad('Gambar rundown wajib diunggah (field "file")');
    if (file.size > MAX_UPLOAD_BYTES) throw bad('Ukuran gambar maksimal 5 MB', HttpStatus.PAYLOAD_TOO_LARGE, ErrorCode.FILE_TOO_LARGE);

    const type = detectFileType(file.buffer);
    if (!type || type.ext === 'pdf') throw bad('Rundown harus berupa gambar JPG atau PNG');
    return { buffer: file.buffer, ext: type.ext, mime: type.mime };
  }

  // Mengembalikan path RELATIF yang disimpan di database (offers/<nama-file>)
  async save(offerId: string, rundown: PreparedRundown): Promise<string> {
    await fs.mkdir(this.dir, { recursive: true });
    const fileName = `${offerId}-${randomBytes(8).toString('hex')}.${rundown.ext}`;
    await fs.writeFile(join(this.dir, fileName), rundown.buffer, { mode: 0o600 });
    return `offers/${fileName}`;
  }

  // Menghapus file lama. Kegagalan hanya dicatat (file yatim tidak boleh menggagalkan permintaan).
  async remove(relativePath: string | null): Promise<void> {
    if (!relativePath) return;
    try {
      await fs.unlink(this.absolutePath(relativePath));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.logger.warn(`Gagal menghapus ${relativePath}: ${(error as Error).message}`);
    }
  }

  absolutePath(relativePath: string): string {
    const base = resolve(this.config.get<string>('UPLOAD_PRIVATE_DIR') ?? './storage/private');
    const full = resolve(base, relativePath);
    // Cegah path traversal: file harus tetap di dalam folder upload
    if (!full.startsWith(base)) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'File tidak ditemukan');
    return full;
  }

  mimeOf(relativePath: string): string {
    return relativePath.endsWith('.png') ? 'image/png' : 'image/jpeg';
  }
}
