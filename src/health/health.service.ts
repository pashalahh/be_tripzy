import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

// Batas waktu menunggu database (5 detik: memberi waktu database cloud seperti Neon yang baru bangun)
const DB_TIMEOUT_MS = 5000;
// Cache singkat 5 detik agar endpoint publik @SkipThrottle() tidak bisa dipakai membanjiri pool DB
const HEALTH_CACHE_TTL_MS = 5000;

export interface HealthCheckResult {
  message: string;
  status: 'ok';
  checks: { database: { status: 'up'; responseMs: number } };
  uptimeSeconds: number;
  timestamp: string;
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);
  private cachedOk: { data: HealthCheckResult; expiresAt: number } | null = null;
  private inFlightCheck: Promise<HealthCheckResult> | null = null;

  constructor(private readonly dataSource: DataSource) {}

  // Memeriksa kesehatan server & koneksi database dengan micro-cache 5 detik dan deduplikasi request paralel
  async check(): Promise<HealthCheckResult> {
    if (this.cachedOk && Date.now() < this.cachedOk.expiresAt) {
      return {
        ...this.cachedOk.data,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      };
    }

    if (this.inFlightCheck) {
      return this.inFlightCheck;
    }

    const promise = this.runDbCheck().finally(() => {
      this.inFlightCheck = null;
    });
    this.inFlightCheck = promise;
    return promise;
  }

  // Menjalankan SELECT 1 ke PostgreSQL dengan timeout yang dibersihkan rapi (anti timer leak)
  private async runDbCheck(): Promise<HealthCheckResult> {
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      await Promise.race([
        this.dataSource.query('SELECT 1'),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout database')), DB_TIMEOUT_MS);
        }),
      ]);
    } catch (error) {
      this.cachedOk = null;
      this.logger.error('Health check gagal', error instanceof Error ? error.stack : String(error));
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.SERVICE_UNAVAILABLE,
        'Server belum siap: database tidak dapat dihubungi',
      );
    } finally {
      if (timer) clearTimeout(timer);
    }

    const result: HealthCheckResult = {
      message: 'Server berjalan',
      status: 'ok',
      checks: { database: { status: 'up', responseMs: Date.now() - startedAt } },
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };

    this.cachedOk = { data: result, expiresAt: Date.now() + HEALTH_CACHE_TTL_MS };
    return result;
  }
}