import { HttpStatus } from '@nestjs/common';
import type { ValidationError } from '@nestjs/common';
import { ErrorCode } from '../constants/error-code.constant.js';
import { AppException, type FieldError } from '../exceptions/app.exception.js';

// Kolom yang dianggap "password" (jika aturan Matches-nya gagal -> kode PASSWORD_WEAK)
const PASSWORD_FIELDS = ['password', 'newPassword'];

// Dipasang di ValidationPipe. Mengubah error class-validator menjadi satu format:
// { errorCode, message, errors: [{ field, message }] }  -> pesan error per kolom (PRD FR-A05)
export function validationExceptionFactory(errors: ValidationError[]) {
  const fieldErrors: FieldError[] = [];
  let passwordWeakMessage: string | null = null;

  const walk = (list: ValidationError[], parent: string) => {
    for (const error of list) {
      const field = parent ? `${parent}.${error.property}` : error.property;

      if (error.constraints) {
        const message = Object.values(error.constraints)[0];
        fieldErrors.push({ field, message });

        if (PASSWORD_FIELDS.includes(error.property) && error.constraints.matches) {
          passwordWeakMessage = error.constraints.matches;
        }
      }
      if (error.children && error.children.length > 0) {
        walk(error.children, field);
      }
    }
  };
  walk(errors, '');

  if (passwordWeakMessage) {
    return new AppException(
      HttpStatus.BAD_REQUEST,
      ErrorCode.PASSWORD_WEAK,
      passwordWeakMessage,
      fieldErrors,
    );
  }

  return new AppException(
    HttpStatus.BAD_REQUEST,
    ErrorCode.VALIDATION_ERROR,
    fieldErrors[0]?.message ?? 'Data yang dikirim tidak valid',
    fieldErrors,
  );
}
