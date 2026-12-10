import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

// ===== Kontrak dengan layanan AI (dibangun terpisah, mis. FastAPI) =====
//   POST {AI_SERVICE_URL}/chatbot         JSON  {message, sessionId}              -> AiChatResult
//   POST {AI_SERVICE_URL}/lens/predict    multipart file "image"                  -> AiLensResult
//   POST {AI_SERVICE_URL}/weather/predict JSON  {latitude, longitude, dates[]}    -> {modelVersion, days: AiWeatherDay[]}
// Autentikasi: header x-api-key = AI_SERVICE_API_KEY (jika diisi).
export interface AiChatResult {
  reply: string;
  intent: string | null;
  confidence: number | null;
  // Parameter yang dikenali dari kalimat, mis. { budget: 1000000, destination: 'Bromo' }
  entities?: Record<string, unknown>;
}

export interface AiLensResult {
  // Kandidat destinasi, diurutkan dari yang paling yakin
  predictions: { label: string; confidence: number }[];
}

export interface AiWeatherDay {
  targetDate: string;
  weatherCondition: 'CERAH' | 'BERAWAN' | 'HUJAN_RINGAN' | 'HUJAN_LEBAT';
  tempMin?: number | null;
  tempMax?: number | null;
  rainProbability?: number | null;
}

const CHAT_TIMEOUT_MS = 15_000;
const LENS_TIMEOUT_MS = 20_000;
const WEATHER_TIMEOUT_MS = 10_000;

// Satu-satunya pintu ke layanan AI (sama seperti MidtransGatewayService untuk pembayaran).
@Injectable()
export class AiClientService {
  private readonly logger = new Logger(AiClientService.name);

  constructor(private readonly config: ConfigService) {}

  get isConfigured(): boolean {
    return !!this.config.get<string>('AI_SERVICE_URL');
  }

  async chat(input: { message: string; sessionId: string }): Promise<AiChatResult> {
    const response = await this.post('/chatbot', JSON.stringify(input), { 'Content-Type': 'application/json' }, CHAT_TIMEOUT_MS);
    const json = (await response.json().catch(() => null)) as Partial<AiChatResult> | null;
    if (!json || typeof json.reply !== 'string') throw this.unavailable('Respons chatbot tidak sesuai kontrak');
    return { reply: json.reply, intent: json.intent ?? null, confidence: json.confidence ?? null, entities: json.entities };
  }

  async predictLens(file: { buffer: Buffer; mimetype: string; originalname: string }): Promise<AiLensResult> {
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }), file.originalname);

    // Content-Type multipart (beserta boundary) diatur otomatis oleh fetch
    const response = await this.post('/lens/predict', form, {}, LENS_TIMEOUT_MS);
    const json = (await response.json().catch(() => null)) as Partial<AiLensResult> | null;
    if (!json || !Array.isArray(json.predictions)) throw this.unavailable('Respons Lens tidak sesuai kontrak');
    return { predictions: json.predictions };
  }

  // Prediksi cuaca jangka panjang (model ML). TIDAK melempar error: null berarti "tidak tersedia",
  // lalu pemanggil memakai cadangan (klimatologi).
  async predictWeather(input: { latitude: number; longitude: number; dates: string[] }): Promise<{ modelVersion: string; days: AiWeatherDay[] } | null> {
    if (!this.isConfigured) return null;
    try {
      const response = await this.post('/weather/predict', JSON.stringify(input), { 'Content-Type': 'application/json' }, WEATHER_TIMEOUT_MS);
      const json = (await response.json()) as { modelVersion?: string; days?: AiWeatherDay[] };
      if (!Array.isArray(json.days) || json.days.length === 0) return null;
      return { modelVersion: json.modelVersion ?? 'ml-v1.0', days: json.days };
    } catch (error) {
      this.logger.warn(`Prediksi cuaca ML gagal, memakai cadangan: ${(error as Error).message}`);
      return null;
    }
  }

  private async post(path: string, body: string | FormData, headers: Record<string, string>, timeoutMs: number): Promise<Response> {
    if (!this.isConfigured) throw this.unavailable('AI_SERVICE_URL belum diatur');

    const apiKey = this.config.get<string>('AI_SERVICE_API_KEY');
    const base = this.config.getOrThrow<string>('AI_SERVICE_URL').replace(/\/+$/, '');

    let response: Response;
    try {
      response = await fetch(`${base}${path}`, {
        method: 'POST',
        body,
        headers: { Accept: 'application/json', ...headers, ...(apiKey ? { 'x-api-key': apiKey } : {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw this.unavailable(`Layanan AI tidak dapat dihubungi: ${(error as Error).message}`);
    }
    if (!response.ok) throw this.unavailable(`Layanan AI membalas HTTP ${response.status}`);
    return response;
  }

  private unavailable(detail: string): AppException {
    this.logger.warn(detail);
    return new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      ErrorCode.SERVICE_UNAVAILABLE,
      'Layanan AI sedang tidak tersedia, coba lagi beberapa saat lagi',
    );
  }
}
