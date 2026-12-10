import { HttpStatus } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { ErrorCode } from '../constants/error-code.constant.js';
import { AppException } from '../exceptions/app.exception.js';

// Kode error PostgreSQL yang sering muncul dan artinya bagi pengguna
//   23505 unique_violation  : data kembar (mis. dua permintaan serentak membuat data yang sama)
//   23503 foreign_key_violation : data masih dipakai tabel lain / mengacu ke data yang tidak ada
//   23514 check_violation   : melanggar aturan CHECK di database
//   23502 not_null_violation: kolom wajib kosong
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
    if (code === '23514' || code === '23502') {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_ERROR,
        'Data yang dikirim melanggar aturan penyimpanan. Periksa kembali isian Anda.',
      );
    }
  }
  throw error;
}
