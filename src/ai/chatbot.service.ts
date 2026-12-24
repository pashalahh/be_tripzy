import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import { ChatbotMessage } from './entities/chatbot-message.entity.js';
import { ChatSender } from './enums/chat-sender.enum.js';
import { AiClientService } from './ai-client.service.js';
import { ChatbotMessageDto } from './dto/ai.dto.js';
import { STATIC_REPLIES, detectLocalIntent } from './chatbot-fallback.js';
import { RecommendationsService } from '../trips/recommendations.service.js';
import { RecommendationQueryDto } from '../trips/dto/recommendation-query.dto.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';

const MAX_BUDGET_IDR = 1_000_000_000;
const MAX_PEOPLE = 100;

const sanitizeBudget = (v: unknown): number | undefined => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const n = Math.round(v);
  return n > 0 && n <= MAX_BUDGET_IDR ? n : undefined;
};

const sanitizePeople = (v: unknown): number | undefined => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const n = Math.trunc(v);
  return n >= 1 && n <= MAX_PEOPLE ? n : undefined;
};

@Injectable()
export class ChatbotService {
  private readonly logger = new Logger(ChatbotService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly ai: AiClientService,
    private readonly recommendations: RecommendationsService,
  ) {}

  async message(userId: string, dto: ChatbotMessageDto) {
    const repo = this.dataSource.getRepository(ChatbotMessage);

    // Jika melanjutkan sesi, pastikan sesi tersebut ada DAN milik pengguna ini (anti session hijacking)
    let sessionId: string;
    if (dto.sessionId) {
      const existing = await repo.findOne({
        where: { sessionId: dto.sessionId },
        select: { id: true, userId: true },
      });
      if (!existing || existing.userId !== userId) {
        throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Sesi chatbot tidak ditemukan');
      }
      sessionId = dto.sessionId;
    } else {
      sessionId = randomUUID();
    }

    await repo.save(repo.create({ userId, sessionId, sender: ChatSender.USER, message: dto.message }));

    let reply: string;
    let intent: string | null;
    let confidence: number | null;
    let budget: number | undefined;
    let people: number | undefined;
    let source: 'ai' | 'fallback' = 'ai';

    try {
      const result = await this.ai.chat({ message: dto.message, sessionId });
      reply = result.reply;
      intent = result.intent;
      confidence = result.confidence;
      budget = sanitizeBudget(result.entities?.budget);
      people = sanitizePeople(result.entities?.people);
    } catch (error) {
      if (!(error instanceof AppException)) throw error;
      source = 'fallback';
      const local = detectLocalIntent(dto.message);
      reply = STATIC_REPLIES[local.intent];
      intent = local.intent;
      confidence = local.confidence;
      budget = local.budget;
      people = local.people;
    }

    let trips: Awaited<ReturnType<RecommendationsService['recommend']>>['items'] = [];
    if (intent === 'cari_trip') {
      const query = Object.assign(new RecommendationQueryDto(), { budget, people: people ?? 1, limit: 3 });
      trips = (await this.recommendations.recommend(query)).items;
      if (source === 'fallback') {
        reply =
          trips.length > 0
            ? STATIC_REPLIES.cari_trip
            : 'Belum ada trip yang cocok dengan kriteria itu. Coba naikkan budget atau ubah jumlah orang.';
      }
    }

    await repo.save(
      repo.create({
        userId,
        sessionId,
        sender: ChatSender.BOT,
        message: reply,
        intent: intent ? intent.slice(0, 40) : null,
        confidence: confidence !== null && confidence >= 0 && confidence <= 1 ? confidence : null,
      }),
    );
    this.logger.debug(`Chatbot ${source} intent=${intent}`);
    return { sessionId, reply, intent, confidence, source, trips };
  }

  // Ambil 200 pesan TERBARU lalu urutkan kronologis (lama -> baru) untuk tampilan chat
  async history(userId: string, sessionId: string) {
    const rows = await this.dataSource.getRepository(ChatbotMessage).find({
      where: { userId, sessionId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: 200,
    });
    rows.reverse();
    return {
      sessionId,
      items: rows.map((m) => ({ id: m.id, sender: m.sender, message: m.message, intent: m.intent, createdAt: m.createdAt })),
    };
  }
}