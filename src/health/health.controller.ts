import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { HealthService } from './health.service.js';

// Publik (tanpa login) agar bisa dipakai Docker, nginx, dan pemantau uptime.
// Tidak dikenai batas permintaan karena dipanggil berkala oleh mesin.
@ApiTags('Health')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @ApiOperation({ summary: 'Cek server hidup dan database terhubung (200 / 503)' })
  @Get()
  check() {
    return this.healthService.check();
  }
}
