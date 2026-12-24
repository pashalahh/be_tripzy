import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const MAX_UA_LENGTH = 150;

// Membersihkan karakter kontrol/baris baru (\r\n) agar header client tidak bisa memalsukan baris log
function sanitizeLogValue(value: string, maxLength: number): string {
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLength);
}

@Injectable()
export class LogMiddlewareMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  // Mencatat ringkasan tiap request HTTP dalam 1 baris terstruktur (hemat kuota rotasi log Docker,
  // tanpa membocorkan query string, dan menurunkan ping /health ke level debug).
  use(req: Request, res: Response, next: NextFunction) {
    const { method, originalUrl, ip } = req;
    const pathOnly = (originalUrl ?? '/').split('?')[0];
    const userAgent = sanitizeLogValue(req.get('user-agent') || 'tidak diketahui', MAX_UA_LENGTH);
    const startTime = Date.now();

    res.on('finish', () => {
      const { statusCode } = res;
      const duration = Date.now() - startTime;
      const logMessage = `${method} ${pathOnly} ${statusCode} ${duration}ms ip=${ip ?? '-'} ua="${userAgent}"`;

      if (statusCode >= 500) {
        this.logger.error(logMessage);
      } else if (statusCode >= 400) {
        this.logger.warn(logMessage);
      } else if (pathOnly === '/health') {
        this.logger.debug(logMessage);
      } else {
        this.logger.log(logMessage);
      }
    });

    next();
  }
}