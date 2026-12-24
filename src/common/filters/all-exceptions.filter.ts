import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import {
  DEFAULT_ERROR_CODE,
  ErrorCode,
} from '../constants/error-code.constant.js';
import { AppException, type FieldError } from '../exceptions/app.exception.js';

// Bentuk SEMUA respons error (dipasangkan dengan TransformResponseInterceptor untuk respons sukses)
export interface ErrorResponse {
  success: false;
  statusCode: number;
  errorCode: string;
  message: string;
  errors?: FieldError[];
  path: string;
  timestamp: string;
}

interface HttpResponseLike {
  status(code: number): { json(body: unknown): void };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  // Menangkap seluruh error pada permintaan HTTP, mencatat detail error 5xx ke log,
  // dan mengembalikan body JSON error dengan format terstandar.
  catch(exception: unknown, host: ArgumentsHost) {
    if (typeof host.getType === 'function' && host.getType() !== 'http') {
      throw exception;
    }

    const context = host.switchToHttp();
    const response = context.getResponse<HttpResponseLike>();
    const request = context.getRequest<{ url: string; method: string }>();
    // Hapus query string agar parameter sensitif tidak ikut tercatat di respons error maupun log
    const cleanPath = (request.url ?? '/').split('?')[0];

    const body = this.buildBody(exception, cleanPath);

    if (body.statusCode >= 500) {
      this.logger.error(
        `${request.method} ${cleanPath}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(body.statusCode).json(body);
  }

  // Membentuk payload ErrorResponse dari berbagai jenis exception tanpa membocorkan detail internal 5xx
  buildBody(exception: unknown, path: string): ErrorResponse {
    const timestamp = new Date().toISOString();

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const raw = exception.getResponse();

      let message = exception.message;
      let errorCode: string | undefined;
      let errors: FieldError[] | undefined;

      if (typeof raw === 'string') {
        message = raw;
      } else if (typeof raw === 'object' && raw !== null) {
        const detail = raw as {
          message?: string | string[];
          errorCode?: string;
          errors?: FieldError[];
        };
        errorCode = detail.errorCode;
        errors = detail.errors;
        if (Array.isArray(detail.message)) {
          message = detail.message[0] ?? message;
        } else if (typeof detail.message === 'string') {
          message = detail.message;
        }
      }

      // Samarkan pesan internal dari HttpException 5xx yang bukan AppException buatan aplikasi
      if (statusCode >= 500 && !(exception instanceof AppException)) {
        message = 'Terjadi kesalahan pada server';
        errors = undefined;
      }

      if (statusCode === HttpStatus.TOO_MANY_REQUESTS && !errorCode) {
        message = 'Terlalu banyak permintaan, coba lagi beberapa saat lagi';
      }

      if (statusCode === HttpStatus.PAYLOAD_TOO_LARGE && !errorCode) {
        message = 'Ukuran file terlalu besar (maksimal 5 MB)';
      }

      return {
        success: false,
        statusCode,
        errorCode: errorCode ?? DEFAULT_ERROR_CODE[statusCode] ?? 'ERROR',
        message,
        ...(errors && errors.length > 0 ? { errors } : {}),
        path,
        timestamp,
      };
    }

    return {
      success: false,
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      errorCode: ErrorCode.INTERNAL_ERROR,
      message: 'Terjadi kesalahan pada server',
      path,
      timestamp,
    };
  }
}