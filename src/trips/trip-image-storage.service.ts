import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { access, mkdir, unlink, writeFile } from 'fs/promises';
import { basename, extname, join, resolve } from 'path';
import type { UploadedDocument } from '../bureaus/interfaces/uploaded-document.interface.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { MAX_UPLOAD_BYTES } from '../common/constants/security.constant.js';
import { detectFileType } from '../common/utils/file-type.util.js';
import { TripImageType } from './enums/trip-image-type.enum.js';
import sharp from 'sharp';

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

// Foto yang SUDAH lolos pemeriksaan tetapi BELUM ditulis ke disk
export interface PreparedTripImage {
  imageType: TripImageType;
  buffer: Buffer;
  ext: 'jpg' | 'png' ;
}

// Rencana penyimpanan: nama file sudah ditentukan. Dibuat SEBELUM menulis ke database,
// agar baris database dan file di disk selalu menunjuk nama yang sama.
export interface PlannedTripImage extends PreparedTripImage {
  fileName: string;
  imagePath: string;
  compressed?: boolean;
}

// Urusan FILE foto trip saja (disk). Urusan database ada di service pemanggil.
// Pola mengikuti BureauDocumentsService / UserAvatarService.
@Injectable()
export class TripImageStorageService {
  private readonly logger = new Logger(TripImageStorageService.name);

  constructor(private readonly config: ConfigService) {}

  private get tripsDir(): string {
    return resolve(this.config.get<string>('UPLOAD_PRIVATE_DIR') ?? './storage/private', 'trips');
  }

  // Langkah 1 - PERIKSA (hanya di memori, belum menyentuh disk).
  // Jenis file dibaca dari ISI-nya, bukan dari nama/ekstensi kiriman client. Foto trip hanya JPG/PNG.
  prepare(imageType: TripImageType, files: UploadedDocument[]): PreparedTripImage[] {
    return files.map((file, index) => {
      const label = file.originalname ? `"${file.originalname}"` : `ke-${index + 1}`;

      if (file.size > MAX_UPLOAD_BYTES) {
        throw new AppException(
          HttpStatus.PAYLOAD_TOO_LARGE,
          ErrorCode.FILE_TOO_LARGE,
          `Ukuran foto ${label} melebihi 5 MB`,
        );
      }

      const detected = detectFileType(file.buffer);
      if (!detected || detected.ext === 'pdf') {
        throw new AppException(
          HttpStatus.UNSUPPORTED_MEDIA_TYPE,
          ErrorCode.FILE_TYPE_NOT_ALLOWED,
          `File ${label} harus berupa foto JPG atau PNG`,
        );
      }

      return { imageType, buffer: file.buffer, ext: detected.ext };
    });
  }

  // Langkah 2 - RENCANAKAN nama file (acak, tidak memakai nama dari client agar tidak bisa ditebak/ditimpa)
  plan(prepared: PreparedTripImage[]): PlannedTripImage[] {
    return prepared.map((image) => {
      const fileName = `${randomUUID()}.${image.ext}`;
      return { ...image, fileName, imagePath: `/uploads/trips/${fileName}` };
    });
  }

  async compressAll(planned: PlannedTripImage[]): Promise<PlannedTripImage[]> {
    return await Promise.all(
      planned.map(async (image) => {
        if (image.compressed) return image;
        const buffer = await this.compressTripImage(image.buffer, image.ext);
        return { ...image, buffer, compressed: true };
      }),
    );
  }

  // Langkah 3 - TULIS ke disk. Dipanggil sebagai langkah TERAKHIR di dalam transaksi database.
  // Jika satu file gagal ditulis, file yang sudah terlanjur ditulis dihapus lagi, lalu error dilempar
  // (sehingga transaksi database ikut dibatalkan).
  async writeAll(planned: PlannedTripImage[]): Promise<void> {
    if (planned.length === 0) return;

    await mkdir(this.tripsDir, { recursive: true, mode: 0o700 });

    const written: PlannedTripImage[] = [];
    try {
      for (const image of planned) {
        const output = image.compressed
          ? image.buffer
          : await this.compressTripImage(image.buffer, image.ext);
        await writeFile(join(this.tripsDir, image.fileName), output, { mode: 0o600 });
        written.push(image);
      }
    } catch (error) {
      await this.removeQuietly(written.map((image) => image.imagePath));
      throw error;
    }
  }

  // Menghapus file tanpa pernah melempar error (dipakai untuk "membersihkan" setelah rollback
  // dan setelah foto dihapus). File yang memang tidak ada dianggap sudah beres.
  async removeQuietly(imagePaths: Array<string | null | undefined>): Promise<void> {
    await Promise.all(
      imagePaths.filter(Boolean).map(async (imagePath) => {
        const fileName = basename(imagePath as string);
        try {
          await unlink(join(this.tripsDir, fileName));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            this.logger.warn(`Gagal menghapus foto ${fileName}: ${(error as Error).message}`);
          }
        }
      }),
    );
  }

  // Lokasi file untuk dikirim ke client
  async resolveFile(imagePath: string) {
    // basename() menjamin path selalu di dalam folder trips (anti path traversal)
    const fileName = basename(imagePath);
    const absolutePath = join(this.tripsDir, fileName);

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
  private async compressTripImage(buffer: Buffer, ext: 'jpg' | 'png'): Promise<Buffer> {
  try {
    const pipeline = sharp(buffer)
      .rotate()
      .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true });

    return ext === 'png'
      ? await pipeline.png({ compressionLevel: 8, palette: true }).toBuffer()
      : await pipeline.jpeg({ quality: 80, mozjpeg: true }).toBuffer();
  } catch {
    // Fallback aman jika buffer bukan gambar utuh (misal saat unit test)
    return buffer;
  }
}
}

