import { HttpStatus } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { ErrorCode } from '../constants/error-code.constant.js';
import { AppException } from '../exceptions/app.exception.js';

// Menerjemahkan kode error PostgreSQL umum (23505, 23503, 23514, 23502, 22P02)
// menjadi AppException yang ramah pengguna alih-alih melempar 500 Internal Server Error.
export function rethrowDbError(error: unknown): never {
  if (error instanceof QueryFailedError) {
    const code = (error.driverError as { code?: string } | undefined)?.code;

    if (code === '23505') {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        'Data bentrok dengan data yang sudah ada. Muat ulang lalu coba lagi.',
      );
    }
    if (code === '23503') {
      throw new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.CONFLICT,
        'Data ini masih dipakai oleh data lain (misalnya pemesanan), sehingga tidak dapat diubah atau dihapus.',
      );
    }
    if (code === '23514' || code === '23502' || code === '22P02') {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Data yang dikirim melanggar aturan penyimpanan. Periksa kembali isian Anda.',
      );
    }
  }
  throw error;
}