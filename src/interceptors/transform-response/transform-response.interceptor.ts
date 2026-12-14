import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

// Definisikan format terlebih dahulu
export interface StandardResponse<T>{
  success: boolean,
  message: string,
  statusCode: number,
  data : T
}

// Pesan default jika service tidak mengirim "message" sendiri (berdasarkan HTTP method)
const DEFAULT_MESSAGES: Record<string, string> = {
  GET: 'Data berhasil diambil',
  POST: 'Data berhasil disimpan',
  PUT: 'Data berhasil diperbarui',
  PATCH: 'Data berhasil diperbarui',
  DELETE: 'Data berhasil dihapus',
};

@Injectable()
export class TransformResponseInterceptor<T = unknown> implements NestInterceptor<T, StandardResponse<unknown>> {
  intercept(context: ExecutionContext, next: CallHandler,): Observable<StandardResponse<unknown>> {
    // Interceptor ini khusus respons HTTP. Acknowledgement WebSocket (chat real-time) dikirim apa adanya,
    // tidak dibungkus { success, message, statusCode, data }.
    if (context.getType() !== 'http') return next.handle() as Observable<StandardResponse<unknown>>;

    // update context
    const httpContext = context.switchToHttp()
    const response = httpContext.getResponse()
    const request = httpContext.getRequest()
    const currentStatusCode = response.statusCode

    return next.handle().pipe(
      map((originalData) => {
        // File (mis. dokumen verifikasi) dikirim apa adanya, TIDAK dibungkus format JSON
        if (originalData instanceof StreamableFile) {
          return originalData as unknown as StandardResponse<unknown>;
        }

        let message = DEFAULT_MESSAGES[request.method] ?? 'Berhasil';
        let data: unknown = originalData ?? null;

        // Jika service mengembalikan object yang punya properti "message" (string),
        // pakai itu sebagai message utama, lalu sisanya menjadi data.
        // Contoh: { message: 'Login berhasil', accessToken: '...' }
        //   -> message: 'Login berhasil', data: { accessToken: '...' }
        if (
          typeof originalData === 'object' &&
          originalData !== null &&
          !Array.isArray(originalData) &&
          typeof (originalData as { message?: unknown }).message === 'string'
        ) {
          const { message: customMessage, ...rest } = originalData as { message: string };
          message = customMessage;
          // Jika tidak ada isi lain selain message, data = null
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
