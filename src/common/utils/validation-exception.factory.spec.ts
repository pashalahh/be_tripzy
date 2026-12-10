import { ValidationError } from 'class-validator';
import { validationExceptionFactory } from './validation-exception.factory.js';

function buatError(property: string, constraints: Record<string, string>): ValidationError {
  const error = new ValidationError();
  error.property = property;
  error.constraints = constraints;
  return error;
}

describe('validationExceptionFactory', () => {
  it('mengubah error class-validator menjadi error per kolom', () => {
    const exception = validationExceptionFactory([
      buatError('email', { isEmail: 'Format email tidak valid' }),
    ]);
    const body = exception.getResponse() as { errorCode: string; errors: unknown[] };

    expect(exception.getStatus()).toBe(400);
    expect(body.errorCode).toBe('VALIDATION_ERROR');
    expect(body.errors).toEqual([{ field: 'email', message: 'Format email tidak valid' }]);
  });

  it('kode menjadi PASSWORD_WEAK jika aturan password (matches) gagal', () => {
    const exception = validationExceptionFactory([
      buatError('password', { matches: 'Password minimal 8 karakter dengan angka dan simbol' }),
    ]);
    const body = exception.getResponse() as { errorCode: string };

    expect(body.errorCode).toBe('PASSWORD_WEAK');
  });
});
