import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { access, mkdir, unlink, writeFile } from 'fs/promises';
import { basename, extname, join, resolve } from 'path';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity.js';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { MAX_AVATAR_BYTES } from '../common/constants/security.constant.js';
import { detectFileType } from '../common/utils/file-type.util.js';
import { compressImageBuffer } from '../common/utils/image-compress.util.js';

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

// Foto profil semua role. File disimpan di folder privat; dibuka lewat endpoint yang butuh login.
@Injectable()
export class UserAvatarService {
  private readonly logger = new Logger(UserAvatarService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly config: ConfigService,
  ) {}

  private get avatarsDir(): string {
    return resolve(this.config.get<string>('UPLOAD_PRIVATE_DIR') ?? './storage/private', 'avatars');
  }

  // Mengganti foto: foto lama otomatis dihapus dari disk
  async upload(userId: string, file?: UploadedDocument) {
    if (!file) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.FILE_REQUIRED,
        'File foto wajib diunggah (field "file")',
      );
    }

    if (file.size > MAX_AVATAR_BYTES) {
      throw new AppException(
        HttpStatus.PAYLOAD_TOO_LARGE,
        ErrorCode.FILE_TOO_LARGE,
        'Ukuran foto maksimal 2 MB',
      );
    }

    // Jenis file dibaca dari isinya. Foto profil hanya JPG atau PNG (PDF ditolak).
    const detected = detectFileType(file.buffer);
    if (!detected || detected.ext === 'pdf') {
      throw new AppException(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        ErrorCode.FILE_TYPE_NOT_ALLOWED,
        'Foto harus berupa JPG atau PNG',
      );
    }

    const user = await this.userRepository.findOneBy({ id: userId });
    if (!user) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'User tidak ditemukan');
    }
    
    const inputMime = MIME_BY_EXT[`.${detected.ext}`] ?? 'image/jpeg';
    const processed = await compressImageBuffer(file.buffer, inputMime, {
      maxWidth: 512,
      maxHeight: 512,
      quality: 80,
    });

    // Pakai hasil kompresi (bukan file.buffer mentah!)
    const outputBuffer = Buffer.isBuffer(processed) ? processed : processed.buffer;
    const outputExt = Buffer.isBuffer(processed) ? detected.ext : (processed.ext ?? detected.ext);
    const cleanExt = outputExt.replace(/^\./, '');

    const fileName = `${randomUUID()}.${cleanExt}`;
    await mkdir(this.avatarsDir, { recursive: true, mode: 0o700 });
    await writeFile(join(this.avatarsDir, fileName), outputBuffer, { mode: 0o600 });
    
    const oldPath = user.avatarPath;
    user.avatarPath = `/uploads/avatars/${fileName}`;

    try {
      await this.userRepository.save(user);
    } catch (error) {
      await this.removeFileQuietly(`/uploads/avatars/${fileName}`);
      throw error;
    }

    await this.removeFileQuietly(oldPath);

    return {
      message: 'Foto profil berhasil diperbarui',
      avatarUrl: `/users/${userId}/avatar`,
    };
  }

  async remove(userId: string) {
    const user = await this.userRepository.findOneBy({ id: userId });
    if (!user) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'User tidak ditemukan');
    }

    const oldPath = user.avatarPath;
    user.avatarPath = null;
    await this.userRepository.save(user);
    await this.removeFileQuietly(oldPath);

    return { message: 'Foto profil dihapus' };
  }

  // Dibuka oleh user yang login (foto Biro perlu terlihat oleh Wisatawan)
  async getFile(userId: string) {
    const user = await this.userRepository.findOneBy({ id: userId });

    if (!user || !user.avatarPath) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Foto profil belum ada');
    }

    // basename() menjamin path selalu di dalam folder avatars (anti path traversal)
    const fileName = basename(user.avatarPath);
    const absolutePath = join(this.avatarsDir, fileName);

    try {
      await access(absolutePath);
    } catch {
      throw new AppException(
        HttpStatus.NOT_FOUND,
        ErrorCode.NOT_FOUND,
        'File foto tidak ditemukan di server',
      );
    }

    return {
      absolutePath,
      mime: MIME_BY_EXT[extname(fileName)] ?? 'application/octet-stream',
    };
  }

  // Menghapus file dari disk tanpa pernah melempar error (juga dipakai saat akun dihapus)
  async removeFileQuietly(avatarPath: string | null | undefined): Promise<void> {
    if (!avatarPath) return;

    try {
      await unlink(join(this.avatarsDir, basename(avatarPath)));
    } catch (error) {
      this.logger.warn(`Gagal menghapus foto ${basename(avatarPath)}: ${(error as Error).message}`);
    }
  }
}
