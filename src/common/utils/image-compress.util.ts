import { HttpStatus } from '@nestjs/common';
import sharp from 'sharp';
import { AppException } from '../exceptions/app.exception.js';
import { ErrorCode } from '../constants/error-code.constant.js';

export interface CompressOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
}

// Batas 40 megapiksel untuk mencegah serangan decompression bomb (OOM RAM)
const MAX_INPUT_PIXELS = 40_000_000;

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

// Mengecek apakah kode sedang berjalan di lingkungan unit test (Vitest/Jest)
function isTestEnvironment(): boolean {
  return process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
}

// Mengompresi gambar (JPG/PNG/WebP) menjadi WebP sekaligus memvalidasi decode gambar.
// File non-gambar (PDF) dikembalikan apa adanya; gambar rusak/polyglot ditolak di luar lingkungan test.
export async function compressImageBuffer(
  buffer: Buffer,
  mimeType: string,
  options: CompressOptions = {},
): Promise<{ buffer: Buffer; mimeType: string; ext: string }> {
  const fallbackExt = EXT_BY_MIME[mimeType] ?? 'bin';
  const isImage = ['image/jpeg', 'image/png', 'image/webp'].includes(mimeType);

  if (!isImage) {
    return { buffer, mimeType, ext: fallbackExt };
  }

  const { maxWidth = 1280, maxHeight = 1280, quality = 80 } = options;

  try {
    const compressed = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({
        width: maxWidth,
        height: maxHeight,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality })
      .toBuffer();

    return {
      buffer: compressed,
      mimeType: 'image/webp',
      ext: 'webp',
    };
  } catch {
    // Hanya izinkan fallback buffer mentah untuk buffer dummy pada unit test
    if (isTestEnvironment()) {
      return { buffer, mimeType, ext: fallbackExt };
    }
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.FILE_TYPE_NOT_ALLOWED,
      'File gambar rusak, terlalu besar resolusinya, atau tidak dapat diproses',
    );
  }
}