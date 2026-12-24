import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFile } from 'fs/promises';

export interface PushMessage {
  title: string;
  body: string | null;
  data: Record<string, string>;
}

export interface PushResult {
  sent: number;
  // Token yang sudah tidak berlaku (aplikasi dihapus / token kedaluwarsa), harus dibuang dari database
  invalidTokens: string[];
  // Kegagalan non-invalid-token (mis. error sementara FCM) yang layak dicoba ulang
  transientFailures?: number;
}

const FCM_MULTICAST_LIMIT = 500;

interface MessagingClient {
  sendEachForMulticast: (message: unknown) => Promise<MulticastResponse>;
}

interface MulticastResponse {
  successCount: number;
  failureCount: number;
  responses: { success: boolean; error?: { code?: string } }[];
}

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private messagingPromise: Promise<MessagingClient> | null = null;

  constructor(private readonly config: ConfigService) {}

  get isConfigured(): boolean {
    return !!(
      this.config.get<string>('FIREBASE_SERVICE_ACCOUNT_JSON')?.trim() ||
      this.config.get<string>('FIREBASE_SERVICE_ACCOUNT_PATH')?.trim()
    );
  }

  private getMessaging(): Promise<MessagingClient> {
    if (!this.messagingPromise) {
      this.messagingPromise = this.initMessaging().catch((error) => {
        // Reset agar percobaan berikutnya bisa menginisialisasi ulang bila masalah sementara
        this.messagingPromise = null;
        throw error;
      });
    }
    return this.messagingPromise;
  }

  private async initMessaging(): Promise<MessagingClient> {
    const jsonInline = this.config.get<string>('FIREBASE_SERVICE_ACCOUNT_JSON')?.trim();
    const raw =
      jsonInline ||
      (await readFile(this.config.getOrThrow<string>('FIREBASE_SERVICE_ACCOUNT_PATH').trim(), 'utf8'));

    const { initializeApp, cert, getApps, getApp } = await import('firebase-admin/app');
    const { getMessaging } = await import('firebase-admin/messaging');

    const app = getApps().length ? getApp() : initializeApp({ credential: cert(JSON.parse(raw)) });
    return getMessaging(app) as unknown as MessagingClient;
  }

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    if (tokens.length === 0) return { sent: 0, invalidTokens: [], transientFailures: 0 };

    const messaging = await this.getMessaging();
    let sent = 0;
    let transientFailures = 0;
    const invalidTokens: string[] = [];

    for (let offset = 0; offset < tokens.length; offset += FCM_MULTICAST_LIMIT) {
      const chunk = tokens.slice(offset, offset + FCM_MULTICAST_LIMIT);
      const response = await messaging.sendEachForMulticast({
        tokens: chunk,
        notification: { title: message.title, ...(message.body ? { body: message.body } : {}) },
        data: message.data,
      });

      sent += response.successCount;
      let chunkInvalid = 0;

      response.responses.forEach((item, index) => {
        if (item.success) return;
        const code = item.error?.code;
        if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
          invalidTokens.push(chunk[index]);
          chunkInvalid += 1;
        } else {
          transientFailures += 1;
        }
      });

      if (response.failureCount > 0) {
        this.logger.warn(
          `${response.failureCount}/${chunk.length} push gagal (${chunkInvalid} token tidak berlaku, ${response.failureCount - chunkInvalid} error sementara)`,
        );
      }
    }

    return { sent, invalidTokens, transientFailures };
  }
}