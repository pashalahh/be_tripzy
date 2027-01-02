import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import Joi from 'joi';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { LogMiddlewareMiddleware } from './middleware/log-middleware/log-middleware.middleware.js';
import { UserModule } from './user/user.module.js';
import { BureausModule } from './bureaus/bureaus.module.js';
import { AuthModule } from './auth/auth.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { DestinationsModule } from './destinations/destinations.module.js';
import { VehicleTypesModule } from './vehicle-types/vehicle-types.module.js';
import { SeederModule } from './seeder/seeder.module.js';
import { RefreshTokensModule } from './refresh-tokens/refresh-tokens.module.js';
import { LoginLogsModule } from './login-logs/login-logs.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { TripsModule } from './trips/trips.module.js';
import { WeatherModule } from './weather/weather.module.js';
import { RatingsModule } from './ratings/ratings.module.js';
import { AutomationModule } from './automation/automation.module.js';
import { ChatModule } from './chat/chat.module.js';
import { TripRequestsModule } from './trip-requests/trip-requests.module.js';
import { AiModule } from './ai/ai.module.js';
import { RbacModule } from './rbac/rbac.module.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { ScheduleModule } from '@nestjs/schedule';
import { HealthModule } from './health/health.module.js';
import { PASSWORD_REGEX } from './common/constants/regex.constant.js';
import { CacheModule } from '@nestjs/cache-manager';
import { createKeyv } from '@keyv/redis';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: Joi.object({
        PORT: Joi.number().default(3000),
        NODE_ENV: Joi.string()
          .valid('development', 'staging', 'production', 'test')
          .default('development'),
        DB_HOST: Joi.string().required(),
        DB_PORT: Joi.number().default(5432),
        DB_USERNAME: Joi.string().required(),
        DB_PASSWORD: Joi.string().required(),
        DB_DATABASE: Joi.string().required(),
        JWT_SECRET: Joi.string().min(32).required(),
        // Redis Caching
        REDIS_HOST: Joi.string().default('localhost'),
        REDIS_PORT: Joi.number().default(6379),
        REDIS_PASSWORD: Joi.string().required(),
        REDIS_DEFAULT_TTL: Joi.number().integer().min(1000).default(60000),
        // Access token PENDEK. Perpanjangan lewat refresh token.
        JWT_EXPIRES_IN: Joi.string().default('15m'),
        REFRESH_TOKEN_DAYS: Joi.number().integer().min(1).max(365).default(30),
        // Folder penyimpanan dokumen verifikasi Biro (privat, tidak disajikan sebagai file statis)
        UPLOAD_PRIVATE_DIR: Joi.string().default('./storage/private'),
        // Alamat web yang boleh memanggil API dari browser (pisahkan dengan koma)
        CORS_ORIGINS: Joi.string().allow('').default(''),
        // Kosongkan = otomatis (aktif hanya saat NODE_ENV=development)
        DB_SYNCHRONIZE: Joi.boolean(),
        // Batas permintaan per IP. false = mati (khusus tes lokal).
        THROTTLE_ENABLED: Joi.boolean().default(true),
        // Batas waktu bayar pesanan (jam). Bawaan 12. Nilai kecil (mis. 0.01 = 36 detik) HANYA untuk tes.
        BOOKING_PAYMENT_HOURS: Joi.number().min(0.005).max(72).default(12),
        // false = penjadwal "hangus otomatis" tidak dijalankan di salinan aplikasi ini
        SCHEDULER_ENABLED: Joi.boolean().default(true),
        // Refund otomatis lewat Midtrans. Kosong = otomatis aktif jika Midtrans sungguhan dipakai (bukan mock).
        REFUND_AUTO_ENABLED: Joi.boolean().allow(''),
        // Layanan AI (chatbot, Lens, cuaca jangka panjang). Kosong = fitur AI memakai cadangan / 503.
        AI_SERVICE_URL: Joi.string().uri().allow(''),
        AI_SERVICE_API_KEY: Joi.string().allow(''),
        // Push notification (Firebase). Isi SALAH SATU. Kosong = push dimatikan, email tetap jalan.
        FIREBASE_SERVICE_ACCOUNT_JSON: Joi.string().allow(''),
        FIREBASE_SERVICE_ACCOUNT_PATH: Joi.string().allow(''),
        // Midtrans. mock = tanpa Midtrans (tes lokal). Kosong = otomatis (sandbox jika server key ada).
        MIDTRANS_MODE: Joi.string().valid('mock', 'sandbox', 'production'),
        MIDTRANS_SERVER_KEY: Joi.string().allow(''),
        MIDTRANS_CLIENT_KEY: Joi.string().allow(''),
        // Email (SMTP). Jika MAIL_HOST kosong, email OTP tidak dikirim.
        MAIL_HOST: Joi.string().allow(''),
        MAIL_PORT: Joi.number().default(587),
        MAIL_SECURE: Joi.boolean().default(false),
        MAIL_USER: Joi.string().allow(''),
        MAIL_PASSWORD: Joi.string().allow(''),
        MAIL_FROM: Joi.string().default('Tripzy <no-reply@tripzy.local>'),
        // Dokumentasi Swagger di /docs. Kosong = aktif hanya saat bukan production.
        SWAGGER_ENABLED: Joi.boolean(),
        // true = koneksi database memakai SSL (wajib untuk Neon)
        DB_SSL: Joi.boolean().default(false),
        // Jumlah proxy di depan aplikasi (ngrok saja = 1; ngrok + nginx = 2)
        TRUST_PROXY_HOPS: Joi.number().integer().min(0).max(5).default(1),
        // Akun admin awal. Password WAJIB kuat; jika kosong, admin tidak dibuat.
        ADMIN_NAME: Joi.string().max(100),
        ADMIN_EMAIL: Joi.string().email(),
        ADMIN_PHONE: Joi.string(),
        ADMIN_PASSWORD: Joi.string()
          .pattern(PASSWORD_REGEX)
          .allow('')
          .messages({
            'string.pattern.base':
              'ADMIN_PASSWORD minimal 8 karakter dengan angka dan simbol',
          }),
      }),
    }),

    // Batas permintaan umum: 100 per menit per IP. Endpoint sensitif (login, daftar, lupa
    // password) memakai batas yang lebih ketat lewat @Throttle di controller-nya.
    // THROTTLE_ENABLED=false HANYA untuk pengujian lokal (mis. Postman Collection Runner
    // yang memanggil register/login puluhan kali). JANGAN dimatikan di server.
    ScheduleModule.forRoot(), // penjadwal (hangus otomatis tiap menit)
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        throttlers: [{ ttl: 60_000, limit: 100 }],
        skipIf: () => String(configService.get('THROTTLE_ENABLED') ?? 'true') === 'false',
      }),
    }),

    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('DB_HOST'),
        port: configService.get<number>('DB_PORT'),
        username: configService.get<string>('DB_USERNAME'),
        password: configService.get<string>('DB_PASSWORD'),
        database: configService.get<string>('DB_DATABASE'),

        // DB_SSL=true wajib untuk database online (Neon, dll). Database lokal/Docker: kosongkan.
        // Sertifikat Neon dikeluarkan otoritas publik, jadi pemeriksaan tetap dinyalakan (aman).
        ssl: String(configService.get('DB_SSL') ?? 'false') === 'true' ? { rejectUnauthorized: true } : false,
        // Neon "tidur" saat sepi (scale to zero); sambungan pertama setelah tidur bisa
        // butuh beberapa detik, jadi batas tunggu dibuat lebih longgar.
        extra: { max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 15_000 },

        autoLoadEntities: true,

        // development = tabel dibuat/diubah otomatis dari entity.
        // Di server, matikan (DB_SYNCHRONIZE=false) dan pakai migrasi.
        synchronize:
          configService.get<string>('DB_SYNCHRONIZE') === undefined
            ? configService.get<string>('NODE_ENV') === 'development'
            : String(configService.get('DB_SYNCHRONIZE')) === 'true',
      }),
    }),

  CacheModule.registerAsync({
    isGlobal: true,
    inject: [ConfigService],
    useFactory: (config: ConfigService) => {
      const host = config.get<string>('REDIS_HOST', 'localhost');
      const port = Number(config.get<number>('REDIS_PORT', 6379));
      const password = encodeURIComponent(config.getOrThrow<string>('REDIS_PASSWORD'));
      const ttl = Number(config.get<number>('REDIS_DEFAULT_TTL', 60000));

      return {
        ttl,
        stores: [createKeyv(`redis://:${password}@${host}:${port}`)],
      };
    },
  }),


    RefreshTokensModule,
    LoginLogsModule,
    NotificationsModule,
    HealthModule,
    UserModule,
    BureausModule,
    AuthModule,
    DashboardModule,
    CategoriesModule,
    DestinationsModule,
    VehicleTypesModule,
    TripsModule,
    BookingsModule,
    WeatherModule,
    RatingsModule,
    AutomationModule,
    ChatModule,
    TripRequestsModule,
    AiModule,
    RbacModule,
    SeederModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Rate limit aktif untuk SEMUA endpoint
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(LogMiddlewareMiddleware).forRoutes('*');
  }
}
