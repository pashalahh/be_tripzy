import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
}

// Mengambil IP dan jenis perangkat pengirim request (untuk login_logs).
// Pemakaian: login(@Body() dto, @ClientInfo() client: ClientMeta)
// Catatan: IP asli di belakang nginx baru terbaca benar jika app.set('trust proxy', 1) aktif (main.ts).
export const ClientInfo = createParamDecorator(
  (_data: unknown, context: ExecutionContext): ClientMeta => {
    const request = context.switchToHttp().getRequest<{
      ip?: string;
      headers: Record<string, string | string[] | undefined>;
    }>();
    const userAgent = request.headers['user-agent'];

    return {
      ip: request.ip ? request.ip.slice(0, 45) : null,
      userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 255) : null,
    };
  },
);
