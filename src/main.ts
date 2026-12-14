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

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Di belakang nginx (VM): baca IP asli pengguna dari header X-Forwarded-For.
  // Tanpa ini, semua pengguna terlihat berasal dari 127.0.0.1 (rate limit & login_logs jadi salah).
  // TRUST_PROXY_HOPS = berapa lapis proxy di depan aplikasi (ngrok saja: 1, ngrok + nginx: 2).
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1));

  // Header keamanan standar (anti-clickjacking, anti-sniffing, dll).
  // Halaman Swagger memakai skrip inline sehingga diblokir CSP bawaan helmet; CSP hanya
  // dimatikan jika Swagger aktif (API ini hanya mengirim JSON, bukan halaman HTML).
  const swaggerEnabled = isSwaggerEnabled();
  app.use(helmet({ contentSecurityPolicy: swaggerEnabled ? false : undefined }));

  // CORS: hanya alamat yang didaftarkan di CORS_ORIGINS (pisahkan dengan koma).
  // Aplikasi mobile (Flutter) tidak terkena CORS, jadi kosong pun aman untuk mobile.
  const origins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins.length > 0 ? origins : false });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
      // Error validasi dibuat seragam: { errorCode, message, errors: [{ field, message }] }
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

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
