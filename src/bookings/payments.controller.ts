import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PaymentsService } from './payments.service.js';
import { SkipThrottle } from '@nestjs/throttler';

// Alamat yang dipanggil SERVER MIDTRANS setelah pelanggan membayar (isi di dashboard Midtrans:
// Settings > Payment > Notification URL). Sengaja TANPA login: keamanannya ada pada signature_key
// yang diperiksa di PaymentsService.handleNotification.
@ApiTags('Pembayaran (Webhook Midtrans)')
@SkipThrottle()
@Controller('payments/midtrans')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @ApiOperation({ summary: 'Webhook Midtrans. Tanda tangan salah = 403, pemberitahuan ulang aman (idempotent)' })
  // Midtrans hanya butuh balasan 200 (bukan 201)
  @HttpCode(HttpStatus.OK)
  @Post('notification')
  // Tipe Record (bukan class DTO): Midtrans mengirim banyak kolom yang tidak kita daftar satu per satu,
  // dan ValidationPipe (whitelist) akan menolaknya jika memakai DTO.
  notification(@Body() body: Record<string, unknown>) {
    return this.paymentsService.handleNotification(body);
  }
}
