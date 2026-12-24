import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

export interface StandardResponse<T> {
  success: boolean;
  message: string;
  statusCode: number;
  data: T;
}

const DEFAULT_MESSAGES: Record<string, string> = {
  GET: 'Data berhasil diambil',
  POST: 'Data berhasil disimpan',
  PUT: 'Data berhasil diperbarui',
  PATCH: 'Data berhasil diperbarui',
  DELETE: 'Data berhasil dihapus',
};

@Injectable()
export class TransformResponseInterceptor<T = unknown>
  implements NestInterceptor<T, StandardResponse<unknown>>
{
  // Membungkus seluruh respons sukses HTTP ke format { success, message, statusCode, data }.
  // Melewati WebSocket dan StreamableFile agar streaming biner/event real-time tetap utuh.
  intercept(context: ExecutionContext, next: CallHandler): Observable<StandardResponse<unknown>> {
    if (context.getType() !== 'http') return next.handle() as Observable<StandardResponse<unknown>>;

    const httpContext = context.switchToHttp();
    const response = httpContext.getResponse<{ statusCode: number }>();
    const request = httpContext.getRequest<{ method: string }>();

    return next.handle().pipe(
      map((originalData) => {
        if (originalData instanceof StreamableFile) {
          return originalData as unknown as StandardResponse<unknown>;
        }

        // Baca statusCode di dalam map() agar perubahan status dinamis dari controller ikut tercermin
        const currentStatusCode = response.statusCode;
        let message = DEFAULT_MESSAGES[request.method] ?? 'Berhasil';
        let data: unknown = originalData ?? null;

        if (
          typeof originalData === 'object' &&
          originalData !== null &&
          !Array.isArray(originalData) &&
          typeof (originalData as { message?: unknown }).message === 'string'
        ) {
          const { message: customMessage, ...rest } = originalData as { message: string };
          message = customMessage;
          data = Object.keys(rest).length > 0 ? rest : null;
        }

        return {
          success: true,
          message,
          statusCode: currentStatusCode,
          data,
        };
      }),
    );
  }
}