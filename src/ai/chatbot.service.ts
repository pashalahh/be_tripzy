import { Injectable, Logger } from '@nestjs/common';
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

@Injectable()
export class ChatbotService {
  private readonly logger = new Logger(ChatbotService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly ai: AiClientService,
    private readonly recommendations: RecommendationsService,
  ) {}

  async message(userId: string, dto: ChatbotMessageDto) {
    const sessionId = dto.sessionId ?? randomUUID();
    const repo = this.dataSource.getRepository(ChatbotMessage);

    // Pesan pengguna disimpan dulu, jadi tidak hilang walau AI gagal menjawab
    await repo.save(repo.create({ userId, sessionId, sender: ChatSender.USER, message: dto.message }));

    // 1) Model AI. 2) Jika tidak tersedia -> cadangan aturan lokal (tetap menjawab hal dasar).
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
      budget = typeof result.entities?.budget === 'number' ? result.entities.budget : undefined;
      people = typeof result.entities?.people === 'number' ? result.entities.people : undefined;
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

    // Pencarian trip: lengkapi jawaban dengan hasil rekomendasi NYATA dari database
    let trips: Awaited<ReturnType<RecommendationsService['recommend']>>['items'] = [];
    if (intent === 'cari_trip') {
      const query = Object.assign(new RecommendationQueryDto(), { budget, people: people ?? 1, limit: 3 });
      trips = (await this.recommendations.recommend(query)).items;
      if (source === 'fallback') {
        reply = trips.length > 0 ? STATIC_REPLIES.cari_trip : 'Belum ada trip yang cocok dengan kriteria itu. Coba naikkan budget atau ubah jumlah orang.';
      }
    }

    await repo.save(repo.create({ userId, sessionId, sender: ChatSender.BOT, message: reply, intent, confidence }));
    this.logger.debug(`Chatbot ${source} intent=${intent}`);
    return { sessionId, reply, intent, confidence, source, trips };
  }

  // Riwayat satu sesi. Sesi milik orang lain tidak muncul (kosong).
  async history(userId: string, sessionId: string) {
    const rows = await this.dataSource.getRepository(ChatbotMessage).find({
      where: { userId, sessionId },
      order: { createdAt: 'ASC', id: 'ASC' },
      take: 200,
    });
    return { sessionId, items: rows.map((m) => ({ id: m.id, sender: m.sender, message: m.message, intent: m.intent, createdAt: m.createdAt })) };
  }
}
