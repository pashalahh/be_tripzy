import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

// Dokumentasi API interaktif di /docs (bisa mencoba endpoint langsung dari browser).
// Aktif saat development, atau jika SWAGGER_ENABLED=true. Di server produksi sebaiknya mati.
export function isSwaggerEnabled(): boolean {
  if (process.env.SWAGGER_ENABLED !== undefined && process.env.SWAGGER_ENABLED !== '') {
    return process.env.SWAGGER_ENABLED === 'true';
  }
  return process.env.NODE_ENV !== 'production';
}

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Tripzy API')
    .setDescription(
      'Platform open trip cerdas Jawa-Bali.\n\n' +
        'Cara mencoba endpoint yang butuh login: jalankan POST /auth/login, salin `accessToken` ' +
        'dari respons, klik tombol **Authorize**, lalu tempel token-nya.\n\n' +
        'Format sukses: `{ success, message, statusCode, data }`. ' +
        'Format error: `{ success:false, statusCode, errorCode, message, errors?, path, timestamp }`.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document, {
    // Token tidak hilang saat halaman di-refresh
    swaggerOptions: { persistAuthorization: true },
  });
}
