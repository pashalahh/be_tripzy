import { CallHandler, ExecutionContext, StreamableFile } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { TransformResponseInterceptor } from './transform-response.interceptor.js';

// Context palsu: hanya berisi method dan status code
function buatContext(method: string, statusCode = 200, type = 'http'): ExecutionContext {
  return {
    getType: () => type,
    switchToHttp: () => ({
      getResponse: () => ({ statusCode }),
      getRequest: () => ({ method }),
    }),
  } as unknown as ExecutionContext;
}

// Handler palsu: mewakili hasil yang dikembalikan controller
function buatHandler(data: unknown): CallHandler {
  return { handle: () => of(data) };
}

describe('TransformResponseInterceptor', () => {
  const interceptor = new TransformResponseInterceptor();

  it('should be defined', () => {
    expect(new TransformResponseInterceptor()).toBeDefined();
  });

  it('WebSocket (chat real-time): balasan dikirim apa adanya, tidak dibungkus', async () => {
    const ack = { ok: true, data: { id: 'm-1' } };
    const result = await lastValueFrom(interceptor.intercept(buatContext('GET', 200, 'ws'), buatHandler(ack)));
    expect(result).toBe(ack);
  });

  it('membungkus data biasa dengan pesan default sesuai HTTP method', async () => {
    const result = await lastValueFrom(
      interceptor.intercept(buatContext('GET'), buatHandler([{ id: 1 }])),
    );

    expect(result).toEqual({
      success: true,
      message: 'Data berhasil diambil',
      statusCode: 200,
      data: [{ id: 1 }],
    });
  });

  it('memakai "message" dari service dan memindahkan sisanya ke data', async () => {
    const result = await lastValueFrom(
      interceptor.intercept(
        buatContext('POST', 201),
        buatHandler({ message: 'Login berhasil', accessToken: 'abc' }),
      ),
    );

    expect(result.message).toBe('Login berhasil');
    expect(result.statusCode).toBe(201);
    expect(result.data).toEqual({ accessToken: 'abc' });
  });

  it('data menjadi null jika service hanya mengirim message', async () => {
    const result = await lastValueFrom(
      interceptor.intercept(
        buatContext('PUT'),
        buatHandler({ message: 'Password berhasil direset' }),
      ),
    );

    expect(result.message).toBe('Password berhasil direset');
    expect(result.data).toBeNull();
  });

  it('memakai pesan default DELETE jika tidak ada message dari service', async () => {
    const result = await lastValueFrom(
      interceptor.intercept(buatContext('DELETE'), buatHandler(undefined)),
    );

    expect(result.message).toBe('Data berhasil dihapus');
    expect(result.data).toBeNull();
  });

  it('file (StreamableFile) dikirim apa adanya, tidak dibungkus JSON', async () => {
    const file = new StreamableFile(Buffer.from('isi file'));

    const result = await lastValueFrom(
      interceptor.intercept(buatContext('GET'), buatHandler(file)),
    );

    expect(result).toBe(file);
  });
});
