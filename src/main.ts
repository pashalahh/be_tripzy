import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import compression from 'compression';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { TransformResponseInterceptor } from './interceptors/transform-response/transform-response.interceptor.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { validationExceptionFactory } from './common/utils/validation-exception.factory.js';
import { isSwaggerEnabled, setupSwagger } from './swagger.js';
import { ChatIoAdapter } from './chat/chat-io.adapter.js';
import { ConfigService } from '@nestjs/config';

// Fungsi utama untuk menginisialisasi dan menjalankan server NestJS
async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);

  // Ambil jumlah hop proxy dari ConfigService yang sudah divalidasi Joi
  app.set('trust proxy', configService.get<number>('TRUST_PROXY_HOPS', 1));

  // Pasang header keamanan HTTP (Helmet)
  const swaggerEnabled = isSwaggerEnabled();
  app.use(helmet({ contentSecurityPolicy: swaggerEnabled ? false : undefined }));

  // Pasang HTTP Gzip Compression: hanya kompres respons teks/JSON di atas 1 KB
  app.use(
    compression({
      threshold: 1024,
      level: 6,
    }),
  );

  // Konfigurasi CORS dari daftar origin di .env
  const origins = (configService.get<string>('CORS_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins.length > 0 ? origins : false });

  // Validasi DTO ketat secara global
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );

  // Seragamkan format respons error dan sukses di seluruh endpoint
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformResponseInterceptor());

  if (swaggerEnabled) {
    setupSwagger(app);
  }

  // Adapter WebSocket (Socket.IO) untuk fitur chat real-time
  app.useWebSocketAdapter(new ChatIoAdapter(app));

  // Tutup koneksi DB & Redis dengan rapi saat container dihentikan
  app.enableShutdownHooks();

  await app.listen(configService.get<number>('PORT', 3000));
}
await bootstrap();