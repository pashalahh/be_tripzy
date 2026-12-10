import { ArgumentsHost, HttpStatus, NotFoundException } from '@nestjs/common';
import { vi } from 'vitest';
import { AllExceptionsFilter } from './all-exceptions.filter.js';
import { AppException } from '../exceptions/app.exception.js';
import { ErrorCode } from '../constants/error-code.constant.js';

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();

  it('should be defined', () => {
    expect(filter).toBeDefined();
  });

  it('AppException: memakai errorCode dan pesan dari exception', () => {
    const body = filter.buildBody(
      new AppException(HttpStatus.CONFLICT, ErrorCode.EMAIL_TAKEN, 'Email sudah digunakan'),
      '/auth/register',
    );

    expect(body.success).toBe(false);
    expect(body.statusCode).toBe(409);
    expect(body.errorCode).toBe('EMAIL_TAKEN');
    expect(body.message).toBe('Email sudah digunakan');
    expect(body.path).toBe('/auth/register');
  });

  it('exception Nest biasa: errorCode diambil dari status HTTP', () => {
    const body = filter.buildBody(new NotFoundException('Data tidak ada'), '/x');

    expect(body.statusCode).toBe(404);
    expect(body.errorCode).toBe('NOT_FOUND');
    expect(body.message).toBe('Data tidak ada');
  });

  it('error per kolom ikut dikirim', () => {
    const body = filter.buildBody(
      new AppException(400, ErrorCode.VALIDATION_ERROR, 'Tidak valid', [
        { field: 'email', message: 'Format email tidak valid' },
      ]),
      '/x',
    );

    expect(body.errors).toEqual([{ field: 'email', message: 'Format email tidak valid' }]);
  });

  it('error tak dikenal menjadi 500 dan detailnya TIDAK bocor ke client', () => {
    const body = filter.buildBody(new Error('password db: rahasia123'), '/x');

    expect(body.statusCode).toBe(500);
    expect(body.errorCode).toBe('INTERNAL_ERROR');
    expect(body.message).toBe('Terjadi kesalahan pada server');
    expect(JSON.stringify(body)).not.toContain('rahasia123');
  });

  it('catch() mengirim respons JSON dengan status yang benar', () => {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ url: '/x', method: 'GET' }),
      }),
    } as unknown as ArgumentsHost;

    filter.catch(new NotFoundException('Tidak ada'), host);

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalled();
  });
});
