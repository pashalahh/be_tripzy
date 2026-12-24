import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { TransformResponseInterceptor } from './interceptors/transform-response/transform-response.interceptor.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { validationExceptionFactory } from './common/utils/validation-exception.factory.js';
import { isSwaggerEnabled, setupSwagger } from './swagger.js';
import { ChatIoAdapter } from './chat/chat-io.adapter.js';
import { ConfigService } from '@nestjs/config';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);

  // Ambil dari ConfigService yang sudah divalidasi Joi (aman meski di .env kosong)
  app.set('trust proxy', configService.get<number>('TRUST_PROXY_HOPS', 1));

  const swaggerEnabled = isSwaggerEnabled();
  app.use(helmet({ contentSecurityPolicy: swaggerEnabled ? false : undefined }));

  const origins = (configService.get<string>('CORS_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins.length > 0 ? origins : false });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      // enableImplicitConversion DIHAPUS agar string "false" tidak berubah jadi boolean true!
      exceptionFactory: validationExceptionFactory,
    }),
  );

  // Semua error (400, 401, 403, 404, 409, 413, 415, 429, 500) keluar dalam satu format
  app.useGlobalFilters(new AllExceptionsFilter());

  app.useGlobalInterceptors(new TransformResponseInterceptor());

  if (swaggerEnabled) {
    setupSwagger(app);
  }

  // WebSocket (Socket.IO) untuk chat real-time, namespace /chat
  app.useWebSocketAdapter(new ChatIoAdapter(app));

  // Saat container dihentikan (docker stop), koneksi database ditutup dengan rapi
  app.enableShutdownHooks();

  await app.listen(configService.get<number>('PORT', 3000));
}
await bootstrap();
