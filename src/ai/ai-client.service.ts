import { HttpStatus, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { WeatherCondition } from '../weather/enums/weather-condition.enum.js';

export interface AiChatResult {
  reply: string;
  intent: string | null;
  confidence: number | null;
  entities?: Record<string, unknown>;
}

export interface AiLensResult {
  predictions: { label: string; confidence: number }[];
}

export interface AiWeatherDay {
  targetDate: string;
  weatherCondition: 'CERAH' | 'BERAWAN' | 'HUJAN_RINGAN' | 'HUJAN_LEBAT';
  tempMin?: number | null;
  tempMax?: number | null;
  rainProbability?: number | null;
}

export interface AiBureauReviewItem {
  docType: string;
  readable: boolean;
  matchesType: boolean;
  extractedName: string | null;
  extractedNumber: string | null;
  notes: string;
}

export interface AiBureauReviewResult {
  recommendation: 'LAYAK' | 'PERLU_CEK_MANUAL';
  confidence: number;
  summary: string;
  missingRequiredDocs: string[];
  issues: string[];
  suggestedNote: string | null;
  documents: AiBureauReviewItem[];
}

const CHAT_TIMEOUT_MS = 15_000;
const LENS_TIMEOUT_MS = 20_000;
const WEATHER_TIMEOUT_MS = 10_000;
const AGENT_REVIEW_TIMEOUT_MS = 45_000;
const VALID_WEATHER_CONDITIONS = new Set<string>(Object.values(WeatherCondition));

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

@Injectable()
export class AiClientService implements OnModuleInit {
  private readonly logger = new Logger(AiClientService.name);

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    const isProd = this.config.get<string>('NODE_ENV') === 'production';
    if (isProd && this.isConfigured && !this.config.get<string>('AI_SERVICE_API_KEY')?.trim()) {
      this.logger.warn('AI_SERVICE_URL diatur di production tanpa AI_SERVICE_API_KEY');
    }
  }

  get isConfigured(): boolean {
    return !!this.config.get<string>('AI_SERVICE_URL')?.trim();
  }

  async chat(input: { message: string; sessionId: string }): Promise<AiChatResult> {
    const response = await this.post('/chatbot', JSON.stringify(input), { 'Content-Type': 'application/json' }, CHAT_TIMEOUT_MS);
    const json = (await response.json().catch(() => null)) as Partial<AiChatResult> | null;
    if (!json || typeof json.reply !== 'string' || !json.reply.trim()) {
      throw this.unavailable('Respons chatbot tidak sesuai kontrak');
    }

    const intent = typeof json.intent === 'string' && json.intent.trim() ? json.intent.trim().slice(0, 40) : null;
    const rawConf = isFiniteNumber(json.confidence) ? json.confidence : null;
    const confidence = rawConf !== null && rawConf >= 0 && rawConf <= 1 ? Math.round(rawConf * 1000) / 1000 : null;
    const entities = json.entities && typeof json.entities === 'object' && !Array.isArray(json.entities) ? json.entities : undefined;

    return { reply: json.reply.trim(), intent, confidence, entities };
  }

  async predictLens(file: { buffer: Buffer; mimetype: string; originalname: string }): Promise<AiLensResult> {
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }), file.originalname);

    const response = await this.post('/lens/predict', form, {}, LENS_TIMEOUT_MS);
    const json = (await response.json().catch(() => null)) as { predictions?: unknown } | null;
    if (!json || !Array.isArray(json.predictions)) {
      throw this.unavailable('Respons Lens tidak sesuai kontrak');
    }

    const predictions = json.predictions
      .filter(
        (item): item is { label: string; confidence: number } =>
          !!item &&
          typeof item === 'object' &&
          typeof (item as { label?: unknown }).label === 'string' &&
          (item as { label: string }).label.trim().length > 0 &&
          isFiniteNumber((item as { confidence?: unknown }).confidence),
      )
      .map((item) => ({
        label: item.label.trim(),
        confidence: Math.max(0, Math.min(1, Math.round(item.confidence * 1000) / 1000)),
      }));

    return { predictions };
  }

  async predictWeather(input: {
    latitude: number;
    longitude: number;
    dates: string[];
  }): Promise<{ modelVersion: string; days: AiWeatherDay[] } | null> {
    if (!this.isConfigured) return null;
    try {
      const response = await this.post('/weather/predict', JSON.stringify(input), { 'Content-Type': 'application/json' }, WEATHER_TIMEOUT_MS);
      const json = (await response.json()) as { modelVersion?: unknown; days?: unknown };
      if (!Array.isArray(json.days) || json.days.length === 0) return null;

      const requested = new Set(input.dates);
      const byDate = new Map<string, AiWeatherDay>();

      for (const item of json.days) {
        if (!item || typeof item !== 'object') return null;
        const d = item as Record<string, unknown>;
        if (typeof d.targetDate !== 'string' || !requested.has(d.targetDate)) return null;
        if (typeof d.weatherCondition !== 'string' || !VALID_WEATHER_CONDITIONS.has(d.weatherCondition)) return null;

        const tempMin = d.tempMin === null || d.tempMin === undefined ? null : isFiniteNumber(d.tempMin) ? Math.round(d.tempMin * 10) / 10 : NaN;
        const tempMax = d.tempMax === null || d.tempMax === undefined ? null : isFiniteNumber(d.tempMax) ? Math.round(d.tempMax * 10) / 10 : NaN;
        if ((tempMin !== null && (Number.isNaN(tempMin) || tempMin < -99.9 || tempMin > 99.9)) ||
            (tempMax !== null && (Number.isNaN(tempMax) || tempMax < -99.9 || tempMax > 99.9))) {
          return null;
        }

        let rainProbability: number | null = null;
        if (d.rainProbability !== null && d.rainProbability !== undefined) {
          if (!isFiniteNumber(d.rainProbability)) return null;
          const rounded = Math.round(d.rainProbability);
          if (rounded < 0 || rounded > 100) return null;
          rainProbability = rounded;
        }

        byDate.set(d.targetDate, {
          targetDate: d.targetDate,
          weatherCondition: d.weatherCondition as AiWeatherDay['weatherCondition'],
          tempMin,
          tempMax,
          rainProbability,
        });
      }

      // Pastikan seluruh tanggal yang diminta terisi lengkap
      if (byDate.size !== requested.size) return null;

      const modelVersion =
        typeof json.modelVersion === 'string' && json.modelVersion.trim() ? json.modelVersion.trim().slice(0, 30) : 'ml-v1.0';
      return { modelVersion, days: Array.from(byDate.values()) };
    } catch (error) {
      this.logger.warn(`Prediksi cuaca ML gagal, memakai cadangan: ${(error as Error).message}`);
      return null;
    }

  }

  async reviewBureauDocuments(input: {
  bureau: {
    companyName: string;
    companyPhone: string;
    address: string | null;
    city: string | null;
  };
  documents: Array<{
    docType: string;
    fileName: string;
    mime: string;
    buffer: Buffer;
  }>;
}): Promise<AiBureauReviewResult> {
  const form = new FormData();
  form.append(
    'metadata',
    JSON.stringify({
      bureau: input.bureau,
      docTypes: input.documents.map((d) => d.docType),
    }),
  );

  for (const doc of input.documents) {
    form.append('files', new Blob([new Uint8Array(doc.buffer)], { type: doc.mime }), doc.fileName);
  }

  const response = await this.post('/agent/verify-bureau', form, {}, AGENT_REVIEW_TIMEOUT_MS);
  const json = (await response.json().catch(() => null)) as Partial<AiBureauReviewResult> | null;

  if (
    !json ||
    (json.recommendation !== 'LAYAK' && json.recommendation !== 'PERLU_CEK_MANUAL') ||
    typeof json.summary !== 'string'
  ) {
    throw this.unavailable('Respons Agentic AI verifikasi biro tidak sesuai kontrak');
  }

  return {
    recommendation: json.recommendation,
    confidence: isFiniteNumber(json.confidence)
      ? Math.max(0, Math.min(1, Math.round(json.confidence * 1000) / 1000))
      : 0.5,
    summary: json.summary.trim(),
    missingRequiredDocs: Array.isArray(json.missingRequiredDocs) ? json.missingRequiredDocs.map(String) : [],
    issues: Array.isArray(json.issues) ? json.issues.map(String) : [],
    suggestedNote: typeof json.suggestedNote === 'string' && json.suggestedNote.trim() ? json.suggestedNote.trim() : null,
    documents: Array.isArray(json.documents) ? json.documents : [],
  };
}

  private async post(path: string, body: string | FormData, headers: Record<string, string>, timeoutMs: number): Promise<Response> {
    if (!this.isConfigured) throw this.unavailable('AI_SERVICE_URL belum diatur');

    const apiKey = this.config.get<string>('AI_SERVICE_API_KEY')?.trim();
    const base = this.config.getOrThrow<string>('AI_SERVICE_URL').trim().replace(/\/+$/, '');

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