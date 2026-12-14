import { IoAdapter } from '@nestjs/platform-socket.io';
import type { ServerOptions } from 'socket.io';

// Adapter Socket.IO: CORS mengikuti CORS_ORIGINS yang sama dengan REST (dibaca saat server dibuat,
// jadi .env sudah termuat). Ukuran paket dibatasi 16 KB: pesan chat maksimal 1000 karakter.
export class ChatIoAdapter extends IoAdapter {
  override createIOServer(port: number, options?: ServerOptions) {
    const origins = (process.env.CORS_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);

    return super.createIOServer(port, {
      ...options,
      cors: { origin: origins.length > 0 ? origins : false },
      maxHttpBufferSize: 16 * 1024,
    } as ServerOptions);
  }
}
