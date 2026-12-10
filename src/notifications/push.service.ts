import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFileSync } from 'fs';

export interface PushMessage {
  title: string;
  body: string | null;
  data: Record<string, string>;
}

export interface PushResult {
  sent: number;
  // Token yang sudah tidak berlaku (aplikasi dihapus / token kedaluwarsa), harus dibuang dari database
  invalidTokens: string[];
}

// Pintu tunggal ke Firebase Cloud Messaging. Jika kunci Firebase belum diisi, push dimatikan
// (isConfigured = false) dan aplikasi tetap berjalan normal.
//   FIREBASE_SERVICE_ACCOUNT_JSON = isi file kunci layanan (satu baris JSON), atau
//   FIREBASE_SERVICE_ACCOUNT_PATH = lokasi file kunci layanan
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private messaging: { sendEachForMulticast: (message: unknown) => Promise<MulticastResponse> } | null = null;

  constructor(private readonly config: ConfigService) {}

  get isConfigured(): boolean {
    return !!(
      this.config.get<string>('FIREBASE_SERVICE_ACCOUNT_JSON') ||
      this.config.get<string>('FIREBASE_SERVICE_ACCOUNT_PATH')
    );
  }

  private async getMessaging() {
    if (this.messaging) return this.messaging;

    const raw =
      this.config.get<string>('FIREBASE_SERVICE_ACCOUNT_JSON') ||
      readFileSync(this.config.getOrThrow<string>('FIREBASE_SERVICE_ACCOUNT_PATH'), 'utf8');

    // Dimuat saat dibutuhkan saja, supaya aplikasi tanpa Firebase tidak membayar biaya startup-nya
    const { initializeApp, cert, getApps, getApp } = await import('firebase-admin/app');
    const { getMessaging } = await import('firebase-admin/messaging');

    const app = getApps().length ? getApp() : initializeApp({ credential: cert(JSON.parse(raw)) });
    this.messaging = getMessaging(app) as unknown as typeof this.messaging;
    return this.messaging!;
  }

  // Melempar error jika Firebase tidak dapat dihubungi (agar dicoba ulang oleh penjadwal)
  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    if (tokens.length === 0) return { sent: 0, invalidTokens: [] };

    const messaging = await this.getMessaging();
    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: { title: message.title, ...(message.body ? { body: message.body } : {}) },
      data: message.data,
    });

    const invalidTokens: string[] = [];
    response.responses.forEach((item, index) => {
      const code = item.error?.code;
      if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
        invalidTokens.push(tokens[index]);
      }
    });

    if (response.failureCount > 0) {
      this.logger.warn(`${response.failureCount}/${tokens.length} push gagal (${invalidTokens.length} token tidak berlaku)`);
    }
    return { sent: response.successCount, invalidTokens };
  }
}

interface MulticastResponse {
  successCount: number;
  failureCount: number;
  responses: { success: boolean; error?: { code?: string } }[];
}
