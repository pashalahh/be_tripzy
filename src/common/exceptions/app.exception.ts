import { HttpException } from '@nestjs/common';
import { ErrorCode } from '../constants/error-code.constant.js';

export interface FieldError {
  field: string;
  message: string;
}

// Exception aplikasi: membawa status HTTP + kode error + pesan Bahasa Indonesia.
// Contoh: throw new AppException(HttpStatus.CONFLICT, ErrorCode.EMAIL_TAKEN, 'Email sudah digunakan');
export class AppException extends HttpException {
  constructor(
    status: number,
    errorCode: ErrorCode,
    message: string,
    errors?: FieldError[],
  ) {
    super({ errorCode, message, errors }, status);
  }
}
