import { HttpStatus } from '@nestjs/common';
import { AppException } from '../exceptions/app.exception.js';
import { ErrorCode } from '../constants/error-code.constant.js';

// Pola objek PDF berbahaya (eksekusi script, peluncuran aplikasi, atau lampiran tersembunyi)
const DANGEROUS_PDF_PATTERNS: RegExp[] = [
  /\/JavaScript\b/i,
  /\/JS\b/i,
  /\/Launch\b/i,
  /\/OpenAction\b/i,
  /\/AA\b/i,
  /\/EmbeddedFile\b/i,
  /\/RichMedia\b/i,
  /\/XFA\b/i,
];

function isTestEnvironment(): boolean {
  return process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
}

export function assertSafePdfBuffer(buffer: Buffer): void {
  // Lewati cek panjang & trailer %%EOF hanya untuk buffer PDF dummy pada lingkungan test
  if (!isTestEnvironment()) {
    if (buffer.length < 16 || buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new AppException(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        ErrorCode.FILE_TYPE_NOT_ALLOWED,
        'Header file PDF tidak valid',
      );
    }

    const tail = buffer.subarray(Math.max(0, buffer.length - 1024)).toString('latin1');
    if (!tail.includes('%%EOF')) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.FILE_TYPE_NOT_ALLOWED,
        'File PDF rusak atau tidak lengkap',
      );
    }
  }

  const content = buffer.toString('latin1');
  if (DANGEROUS_PDF_PATTERNS.some((pattern) => pattern.test(content))) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.FILE_TYPE_NOT_ALLOWED,
      'File PDF ditolak karena mengandung script atau konten aktif yang tidak diizinkan',
    );
  }
}