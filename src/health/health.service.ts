import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

// Batas waktu menunggu database. Lebih lama dari ini dianggap "tidak sehat".
// (5 detik: database Neon yang baru "bangun" dari tidur butuh waktu sedikit lebih lama)
const DB_TIMEOUT_MS = 5000;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly dataSource: DataSource) {}

  // Memeriksa server hidup DAN database bisa dijawab.
  // Berhasil -> 200. Database bermasalah -> 503 (pemantau/Docker menganggap server belum siap).
  async check() {
    const startedAt = Date.now();

    try {
      await Promise.race([
        this.dataSource.query('SELECT 1'),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('timeout database')), DB_TIMEOUT_MS),
        ),
      ]);
    } catch (error) {
      // Detail error hanya di log, tidak dikirim ke client
      this.logger.error('Health check gagal', error instanceof Error ? error.stack : String(error));
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.SERVICE_UNAVAILABLE,
        'Server belum siap: database tidak dapat dihubungi',
      );
    }

    return {
      message: 'Server berjalan',
      status: 'ok',
      checks: { database: { status: 'up', responseMs: Date.now() - startedAt } },
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
