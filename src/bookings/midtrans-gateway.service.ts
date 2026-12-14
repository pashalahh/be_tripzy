import { HttpStatus, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

export type GatewayMode = 'mock' | 'sandbox' | 'production';

export interface SnapTransactionInput {
  orderId: string;
  grossAmount: number;
  customer: { name: string; email: string; phone?: string | null };
  expiryMinutes: number;
}

export interface RefundInput {
  orderId: string;
  amount: number;
  reason: string;
  // Kunci unik per refund. Midtrans menolak refund_key yang sama dua kali, jadi pengiriman ulang
  // karena timeout tidak akan mengembalikan uang dua kali.
  refundKey: string;
}

export interface RefundResult {
  success: boolean;
  // true = layak dicoba lagi (Midtrans/jaringan bermasalah). false = ditolak permanen
  // (mis. metode bayar tidak mendukung refund lewat API, seperti transfer bank): serahkan ke Admin.
  retryable: boolean;
  message: string;
}

export interface SnapTransactionResult {
  token: string;
  redirectUrl: string;
}

const BASES: Record<Exclude<GatewayMode, 'mock'>, { snap: string; api: string }> = {
  sandbox: { snap: 'https://app.sandbox.midtrans.com', api: 'https://api.sandbox.midtrans.com' },
  production: { snap: 'https://app.midtrans.com', api: 'https://api.midtrans.com' },
};

const REQUEST_TIMEOUT_MS = 10_000;
// Kunci tanda tangan MODE MOCK jika MIDTRANS_SERVER_KEY kosong. Hanya untuk tes lokal;
// di production aplikasi menolak start jika masih mode mock (lihat onModuleInit).
const MOCK_SERVER_KEY = 'mock-server-key';

// Satu-satunya pintu ke Midtrans. Seluruh aplikasi hanya bicara dengan kelas ini, sehingga
// mudah diganti/di-mock dan kunci rahasia tidak tersebar.
@Injectable()
export class MidtransGatewayService implements OnModuleInit {
  private readonly logger = new Logger(MidtransGatewayService.name);

  constructor(private readonly config: ConfigService) {}

  get serverKey(): string {
    return this.config.get<string>('MIDTRANS_SERVER_KEY') ?? '';
  }

  // mock       = tanpa Midtrans sungguhan (tes lokal, Postman). Token palsu, tanda tangan memakai kunci tes.
  // sandbox    = Midtrans Sandbox (uang uji). production = uang asli.
  get mode(): GatewayMode {
    const explicit = this.config.get<string>('MIDTRANS_MODE') as GatewayMode | undefined;
    if (explicit) return explicit;
    return this.serverKey ? 'sandbox' : 'mock';
  }

  get isMock(): boolean {
    return this.mode === 'mock';
  }

  // Kunci untuk menghitung/memeriksa signature_key
  private get signingKey(): string {
    return (
      this.config.get<string>('MIDTRANS_SIGNATURE_KEY')?.trim() ||
      this.serverKey ||
      MOCK_SERVER_KEY
    );
  }

  onModuleInit() {
    const isProduction = this.config.get<string>('NODE_ENV') === 'production';

    // Mode mock berarti siapa pun yang tahu kunci tes bisa memalsukan "pembayaran lunas".
    // Di production itu berarti trip gratis, jadi aplikasi sengaja TIDAK mau start.
    if (isProduction && (this.isMock || !this.serverKey)) {
      throw new Error(
        'Production membutuhkan MIDTRANS_MODE=sandbox/production dan MIDTRANS_SERVER_KEY. ' +
          'Mode mock hanya untuk development.',
      );
    }
    if (!this.isMock && !this.serverKey) {
      throw new Error('MIDTRANS_SERVER_KEY wajib diisi untuk mode sandbox/production');
    }
    if (this.isMock) {
      this.logger.warn('Pembayaran berjalan dalam MODE MOCK (tanpa Midtrans sungguhan)');
    }
  }

  // Meminta token pembayaran (Snap) ke Midtrans
  async createSnapTransaction(input: SnapTransactionInput): Promise<SnapTransactionResult> {
    if (this.isMock) {
      const token = `mock-${randomUUID()}`;
      return { token, redirectUrl: this.redirectUrlFor(token) };
    }

    const body = {
      transaction_details: { order_id: input.orderId, gross_amount: Math.round(input.grossAmount) },
      customer_details: {
        first_name: input.customer.name.slice(0, 50),
        email: input.customer.email,
        ...(input.customer.phone ? { phone: input.customer.phone } : {}),
      },
      // Midtrans ikut menutup pembayaran saat batas waktu kita habis
      expiry: { unit: 'minute', duration: Math.max(1, input.expiryMinutes) },
    };

    const response = await this.request(`${this.base().snap}/snap/v1/transactions`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    const json = (await response.json().catch(() => ({}))) as { token?: string; redirect_url?: string };

    if (!response.ok || !json.token) {
      this.logger.error(`Midtrans menolak pembuatan transaksi (HTTP ${response.status})`);
      throw this.gatewayError();
    }
    return { token: json.token, redirectUrl: json.redirect_url ?? this.redirectUrlFor(json.token) };
  }

  // Menanyakan status terkini ke Midtrans (cadangan jika webhook tidak sampai). Mock: tidak ada.
  async getTransactionStatus(orderId: string): Promise<Record<string, unknown> | null> {
    if (this.isMock) return null;

    try {
      const response = await this.request(
        `${this.base().api}/v2/${encodeURIComponent(orderId)}/status`,
        { method: 'GET' },
      );
      if (!response.ok) return null;
      return (await response.json()) as Record<string, unknown>;
    } catch (error) {
      this.logger.warn(`Gagal menanyakan status ${orderId}: ${(error as Error).message}`);
      return null;
    }
  }

  // Membatalkan transaksi yang belum dibayar saat pesanan dibatalkan. Upaya terbaik:
  // jika gagal, pembayaran yang nanti masuk tetap aman karena ditangani sebagai refund (lihat PaymentsService).
  async cancelTransaction(orderId: string): Promise<void> {
    if (this.isMock) return;

    try {
      await this.request(`${this.base().api}/v2/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' });
    } catch (error) {
      this.logger.warn(`Gagal membatalkan transaksi ${orderId}: ${(error as Error).message}`);
    }
  }

  // Mengembalikan dana ke Wisatawan lewat API Midtrans (POST /v2/{order_id}/refund).
  // TIDAK PERNAH melempar error: hasilnya dikembalikan sebagai RefundResult agar pemanggil
  // bisa memutuskan (coba lagi / serahkan ke Admin) dan mencatatnya dengan rapi.
  // Catatan: Midtrans hanya mendukung refund via API untuk sebagian metode bayar (kartu, GoPay,
  // ShopeePay, QRIS). Transfer bank/VA ditolak dan harus ditransfer manual oleh Admin.
  async refundTransaction(input: RefundInput): Promise<RefundResult> {
    if (this.isMock) return { success: true, retryable: false, message: 'Refund mock berhasil' };

    let response: Response;
    try {
      response = await this.request(`${this.base().api}/v2/${encodeURIComponent(input.orderId)}/refund`, {
        method: 'POST',
        body: JSON.stringify({
          refund_key: input.refundKey,
          amount: Math.round(input.amount),
          reason: input.reason.slice(0, 200),
        }),
      });
    } catch {
      return { success: false, retryable: true, message: 'Midtrans tidak dapat dihubungi' };
    }

    const json = (await response.json().catch(() => ({}))) as { status_code?: string; status_message?: string };
    const code = String(json.status_code ?? response.status);
    const message = json.status_message ?? `HTTP ${response.status}`;

    if (code === '200') return { success: true, retryable: false, message };
    this.logger.warn(`Midtrans menolak refund ${input.orderId}: ${code} ${message}`);
    return { success: false, retryable: code.startsWith('5') || response.status >= 500, message };
  }

  // Memeriksa bahwa pemberitahuan benar-benar dari Midtrans:
  //   signature_key == SHA512(order_id + status_code + gross_amount + ServerKey)
  // Orang lain tidak bisa menghitungnya karena tidak tahu Server Key.
  verifySignature(body: Record<string, unknown>): boolean {
    const { order_id, status_code, gross_amount, signature_key } = body;
    if (
      typeof order_id !== 'string' ||
      typeof status_code !== 'string' ||
      typeof gross_amount !== 'string' ||
      typeof signature_key !== 'string'
    ) {
      return false;
    }

    const expected = createHash('sha512')
      .update(order_id + status_code + gross_amount + this.signingKey)
      .digest('hex');

    const given = Buffer.from(signature_key.toLowerCase(), 'utf8');
    const wanted = Buffer.from(expected, 'utf8');
    // timingSafeEqual: waktu pembandingan tidak membocorkan seberapa mirip tebakan penyerang
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  }

  // Tautan halaman bayar Midtrans dari token (dipakai ulang saat pembayaran dibuka kembali)
  redirectUrlFor(token: string): string {
    const snapBase = this.isMock ? BASES.sandbox.snap : this.base().snap;
    return `${snapBase}/snap/v2/vtweb/${token}`;
  }

  private base() {
    return BASES[this.mode === 'production' ? 'production' : 'sandbox'];
  }

  private async request(url: string, init: { method: string; body?: string }): Promise<Response> {
    const auth = Buffer.from(`${this.serverKey}:`).toString('base64');

    try {
      return await fetch(url, {
        ...init,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Basic ${auth}`,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(`Midtrans tidak dapat dihubungi: ${(error as Error).message}`);
      throw this.gatewayError();
    }
  }

  private gatewayError(): AppException {
    return new AppException(
      HttpStatus.BAD_GATEWAY,
      ErrorCode.PAYMENT_GATEWAY_ERROR,
      'Layanan pembayaran sedang bermasalah, coba lagi beberapa saat lagi',
    );
  }
}
