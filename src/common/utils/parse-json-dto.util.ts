import { HttpStatus } from '@nestjs/common';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AppException } from '../exceptions/app.exception.js';
import { ErrorCode } from '../constants/error-code.constant.js';
import { validationExceptionFactory } from './validation-exception.factory.js';

const MAX_JSON_FIELD_BYTES = 100 * 1024; // 100 KB

// Mem-parsing dan memvalidasi field string JSON pada request multipart/form-data
// menggunakan aturan class-validator yang sama ketatnya dengan ValidationPipe global.
export function parseJsonDto<T extends object>(
  dtoClass: ClassConstructor<T>,
  raw: unknown,
  fieldName = 'data',
): T {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_ERROR,
      `Field "${fieldName}" wajib diisi (teks JSON)`,
      [{ field: fieldName, message: `Field "${fieldName}" wajib diisi (teks JSON)` }],
    );
  }

  if (Buffer.byteLength(raw, 'utf8') > MAX_JSON_FIELD_BYTES) {
    throw new AppException(
      HttpStatus.PAYLOAD_TOO_LARGE,
      ErrorCode.FILE_TOO_LARGE,
      `Field "${fieldName}" melebihi ukuran maksimal`,
      [{ field: fieldName, message: `Field "${fieldName}" terlalu besar` }],
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_ERROR,
      `Field "${fieldName}" bukan JSON yang valid`,
      [{ field: fieldName, message: `Field "${fieldName}" bukan JSON yang valid` }],
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.VALIDATION_ERROR,
      `Field "${fieldName}" harus berupa objek JSON`,
      [{ field: fieldName, message: `Field "${fieldName}" harus berupa objek JSON` }],
    );
  }

  const instance = plainToInstance(dtoClass, parsed);
  const errors = validateSync(instance, { whitelist: true, forbidNonWhitelisted: true });
  if (errors.length > 0) {
    throw validationExceptionFactory(errors);
  }
  return instance;
}