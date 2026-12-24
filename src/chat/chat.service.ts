import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Conversation } from './entities/conversation.entity.js';
import { ConversationMessage } from './entities/conversation-message.entity.js';
import { MessageKind } from './enums/message-kind.enum.js';
import { MessageQueryDto, SendMessageDto, StartConversationDto } from './dto/chat.dto.js';
import { Bureau } from '../bureaus/entities/bureau.entity.js';
import { VerificationStatus } from '../bureaus/enums/verification-status.enum.js';
import { Trip } from '../trips/entities/trip.entity.js';
import { User } from '../user/entities/user.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { NotificationRefType, NotificationType } from '../notifications/enums/notification-type.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { paginate } from '../common/utils/paginate.util.js';
import { PUBLIC_DETAIL_STATUSES, TripStatus } from '../trips/enums/trip-status.enum.js';

type Side = 'TOURIST' | 'BUREAU';
const MAX_ANNOUNCEMENT_RECIPIENTS = 500;

@Injectable()
export class ChatService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  // ===================== MEMULAI (hanya Wisatawan) =====================
  // Idempotent: satu pasangan Wisatawan-Biro hanya punya satu percakapan (UNIQUE di database).
  async start(touristId: string, dto: StartConversationDto) {
    const bureau = await this.dataSource.getRepository(Bureau).findOne({ where: { id: dto.bureauId }, relations: { user: true } });
    if (!bureau || bureau.verificationStatus !== VerificationStatus.VERIFIED || !bureau.user?.isActive) {
      throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Biro tidak ditemukan');
    }
    if (dto.tripId) {
      const trip = await this.dataSource.getRepository(Trip).findOneBy({ id: dto.tripId, bureauId: bureau.id });
      const viewable =
        !!trip &&
        (trip.isCustom
          ? trip.ownerUserId === touristId
          : !trip.isHidden && [...PUBLIC_DETAIL_STATUSES, TripStatus.COMPLETED].includes(trip.status));
      if (!viewable) {
        throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Trip tidak ditemukan pada Biro ini');
      }
    }

    const conversation = await this.ensureConversation(this.dataSource.manager, touristId, bureau.id, dto.tripId ?? null);
    return { id: conversation.id, bureauId: bureau.id, tripId: conversation.tripId };
  }

  // INSERT ... ON CONFLICT DO NOTHING lalu baca: aman walau dua permintaan membuat percakapan yang sama serentak
  private async ensureConversation(manager: EntityManager, touristId: string, bureauId: string, tripId: string | null): Promise<Conversation> {
    await manager
      .createQueryBuilder()
      .insert()
      .into(Conversation)
      .values({ touristId, bureauId, tripId })
      .orIgnore()
      .execute();
    return await manager.getRepository(Conversation).findOneByOrFail({ touristId, bureauId });
  }

  // ===================== DAFTAR PERCAKAPAN SAYA =====================
  async listMine(userId: string, query: PaginationQueryDto) {
    const where = `(c.tourist_id = $1 OR b.user_id = $1)`;
    const [{ total }]: { total: number }[] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS total FROM conversations c JOIN bureaus b ON b.id = c.bureau_id WHERE ${where}`,
      [userId],
    );

    const rows: Record<string, unknown>[] = await this.dataSource.query(
      `SELECT c.id, c.trip_id, c.last_message_at, c.tourist_id,
              b.id AS bureau_id, b.company_name, u.name AS tourist_name,
              (SELECT m.body FROM conversation_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_body,
              (SELECT COUNT(*)::int FROM conversation_messages m
                WHERE m.conversation_id = c.id AND m.sender_id <> $1
                  AND m.created_at > COALESCE(CASE WHEN c.tourist_id = $1 THEN c.tourist_last_read_at ELSE c.bureau_last_read_at END, 'epoch'::timestamptz)) AS unread
         FROM conversations c
         JOIN bureaus b ON b.id = c.bureau_id
         JOIN users u ON u.id = c.tourist_id
        WHERE ${where}
        ORDER BY c.last_message_at DESC NULLS LAST, c.created_at DESC, c.id ASC
        LIMIT $2 OFFSET $3`,
      [userId, query.limit, (query.page - 1) * query.limit],
    );

    const items = rows.map((r) => {
      const isTourist = r.tourist_id === userId;
      return {
        id: r.id,
        tripId: r.trip_id,
        // Lawan bicara: Wisatawan melihat nama Biro, Biro melihat nama Wisatawan
        with: isTourist ? { type: 'BUREAU', id: r.bureau_id, name: r.company_name } : { type: 'TOURIST', id: r.tourist_id, name: r.tourist_name },
        lastMessage: r.last_body,
        lastMessageAt: r.last_message_at,
        unreadCount: r.unread,
      };
    });
    return paginate(items, total, query.page, query.limit);
  }

  async countUnread(userId: string): Promise<{ unreadCount: number }> {
    const [row]: { count: number }[] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS count
         FROM conversation_messages m
         JOIN conversations c ON c.id = m.conversation_id
         JOIN bureaus b ON b.id = c.bureau_id
        WHERE (c.tourist_id = $1 OR b.user_id = $1) AND m.sender_id <> $1
          AND m.created_at > COALESCE(CASE WHEN c.tourist_id = $1 THEN c.tourist_last_read_at ELSE c.bureau_last_read_at END, 'epoch'::timestamptz)`,
      [userId],
    );
    return { unreadCount: row.count };
  }

  // ===================== PESAN =====================
  async listMessages(userId: string, conversationId: string, query: MessageQueryDto) {
    await this.requireParticipant(this.dataSource.manager, conversationId, userId);

    const qb = this.dataSource
      .getRepository(ConversationMessage)
      .createQueryBuilder('m')
      .where('m.conversationId = :conversationId', { conversationId })
      .orderBy('m.createdAt', 'DESC')
      .addOrderBy('m.id', 'DESC')
      .take(query.limit + 1);

    if (query.before && query.beforeId) {
      qb.andWhere('(m.createdAt < :before OR (m.createdAt = :before AND m.id < :beforeId))', {
        before: query.before,
        beforeId: query.beforeId,
      });
    } else if (query.before) {
      qb.andWhere('m.createdAt < :before', { before: query.before });
    }

    const rows = await qb.getMany();
    const hasMore = rows.length > query.limit;
    const items = rows.slice(0, query.limit);
    const last = items[items.length - 1];

    return {
      items: items.map((m) => ({
        id: m.id,
        senderId: m.senderId,
        mine: m.senderId === userId,
        kind: m.kind,
        body: m.body,
        tripId: m.tripId,
        bookingId: m.bookingId,
        createdAt: m.createdAt,
      })),
      nextBefore: hasMore ? last.createdAt : null,
      nextBeforeId: hasMore ? last.id : null,
    };
  }

  // Versi REST lama: mengembalikan bentuk respons yang sama seperti sebelumnya
  async send(userId: string, conversationId: string, dto: SendMessageDto) {
    const { message } = await this.sendMessage(userId, conversationId, dto);
    return { id: message.id, kind: message.kind, body: message.body, createdAt: message.createdAt };
  }

  // Inti pengiriman pesan (dipakai REST dan WebSocket). Semua dalam SATU transaksi:
  // simpan pesan + perbarui last_message_at + (opsional) buat notifikasi CHAT_NEW.
  // opts.shouldNotify: dipanggil dengan id penerima; kembalikan false jika penerima sedang
  // online (sudah menerima pesan langsung lewat WebSocket) sehingga notifikasi tidak perlu dibuat.
  async sendMessage(
    userId: string,
    conversationId: string,
    dto: SendMessageDto,
    opts: { shouldNotify?: (recipientId: string) => boolean | Promise<boolean> } = {},
  ) {
    return await this.dataSource.transaction(async (manager) => {
      // Baris percakapan dikunci: pesan dalam satu percakapan tersimpan berurutan dan tanpa tabrakan
      const { conversation, side } = await this.requireParticipant(manager, conversationId, userId, true);

      const bureau = await manager.getRepository(Bureau).findOne({ where: { id: conversation.bureauId }, relations: { user: true } });
      if (!bureau || bureau.verificationStatus !== VerificationStatus.VERIFIED || !bureau.user?.isActive) {
        throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, 'Percakapan ini sudah tidak dapat digunakan');
      }

      const message = await this.insertMessage(manager, conversation, { senderId: userId, kind: MessageKind.TEXT, body: dto.body, side });

      // Beri tahu lawan bicara. Notifikasi "pesan baru" yang BELUM dibaca untuk percakapan ini cukup satu,
      // supaya penerima tidak dibanjiri.
      const recipientId = side === 'TOURIST' ? bureau.userId : conversation.touristId;
      const notify = opts.shouldNotify ? await opts.shouldNotify(recipientId) : true;
      const pending = notify
        ? await manager.query(
            `SELECT 1 FROM notifications WHERE user_id = $1 AND type = 'CHAT_NEW' AND ref_id = $2 AND is_read = false LIMIT 1`,
            [recipientId, conversation.id],
          )
        : [{}];
      if (pending.length === 0) {
        const sender = await manager.getRepository(User).findOneBy({ id: userId });
        await this.notifications.create(
          {
            userId: recipientId,
            type: NotificationType.CHAT_NEW,
            title: 'Pesan baru',
            body: `${side === 'TOURIST' ? (sender?.name ?? 'Pengguna') : bureau.companyName}: ${dto.body.slice(0, 80)}`,
            refType: NotificationRefType.CONVERSATION,
            refId: conversation.id,
          },
          manager,
        );
      }
      return {
        recipientId,
        message: {
          id: message.id,
          conversationId: conversation.id,
          senderId: userId,
          kind: message.kind,
          body: message.body,
          createdAt: message.createdAt,
        },
      };
    });
  }

  async markRead(userId: string, conversationId: string) {
    await this.markReadAt(userId, conversationId);
    return { message: 'Percakapan ditandai sudah dibaca' };
  }

  // Sama seperti markRead, tetapi mengembalikan waktu baca + id lawan bicara (untuk event WebSocket)
  async markReadAt(userId: string, conversationId: string) {
    const { conversation, side } = await this.requireParticipant(this.dataSource.manager, conversationId, userId);
    const repo = this.dataSource.getRepository(Conversation);
    await repo.update({ id: conversationId }, side === 'TOURIST' ? { touristLastReadAt: () => 'NOW()' } : { bureauLastReadAt: () => 'NOW()' });
    const fresh = await repo.findOneByOrFail({ id: conversationId });
    return {
      readAt: (side === 'TOURIST' ? fresh.touristLastReadAt : fresh.bureauLastReadAt) as Date,
      otherUserId: side === 'TOURIST' ? conversation.bureau.userId : conversation.touristId,
    };
  }

  // Dipakai gateway saat chat:join. Bukan peserta -> 403, percakapan tidak ada -> 404 (anti-IDOR).
  async assertParticipant(userId: string, conversationId: string): Promise<void> {
    await this.requireParticipant(this.dataSource.manager, conversationId, userId);
  }

  // ===================== OTOMATIS: konfirmasi setelah pembayaran =====================
  // Dipanggil PaymentsService di dalam transaksi pembayaran (dengan "savepoint", lihat pemanggilnya).
  async postBookingConfirmation(
    manager: EntityManager,
    input: { touristId: string; bureauId: string; tripId: string; bookingId: string; bookingCode: string; tripTitle: string; participantCount: number },
  ): Promise<void> {
    const conversation = await this.ensureConversation(manager, input.touristId, input.bureauId, input.tripId);
    await this.insertMessage(manager, conversation, {
      senderId: input.touristId,
      kind: MessageKind.BOOKING_CONFIRM,
      body: `Halo, saya sudah membayar trip "${input.tripTitle}" untuk ${input.participantCount} peserta. Kode booking: ${input.bookingCode}.`,
      tripId: input.tripId,
      bookingId: input.bookingId,
      side: 'TOURIST',
    });
  }

  // ===================== BIRO: pengumuman ke peserta trip =====================
  async announce(bureauUserId: string, tripId: string, dto: SendMessageDto) {
    const bureau = await this.dataSource.getRepository(Bureau).findOneBy({ userId: bureauUserId });
    const trip = bureau ? await this.dataSource.getRepository(Trip).findOneBy({ id: tripId, bureauId: bureau.id }) : null;
    if (!bureau || !trip) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Trip tidak ditemukan');

    const recipients: { user_id: string }[] = await this.dataSource.query(
      `SELECT DISTINCT b.user_id
         FROM bookings b
         JOIN users u ON u.id = b.user_id
        WHERE b.trip_id = $1 AND b.status = 'PAID' AND b.deleted_at IS NULL
          AND u.is_active = true AND u.deleted_at IS NULL
        LIMIT $2`,
      [tripId, MAX_ANNOUNCEMENT_RECIPIENTS],
    );

    await this.dataSource.transaction(async (manager) => {
      for (const { user_id } of recipients) {
        const conversation = await this.ensureConversation(manager, user_id, bureau.id, tripId);
        await this.insertMessage(manager, conversation, {
          senderId: bureauUserId,
          kind: MessageKind.ANNOUNCEMENT,
          body: dto.body,
          tripId,
          side: 'BUREAU',
        });
        await this.notifications.create(
          {
            userId: user_id,
            type: NotificationType.CHAT_NEW,
            title: `Pengumuman: ${trip.title}`,
            body: dto.body.slice(0, 100),
            refType: NotificationRefType.CONVERSATION,
            refId: conversation.id,
          },
          manager,
        );
      }
    });
    return { message: 'Pengumuman terkirim', recipients: recipients.length };
  }

  // ===================== bantu =====================
  // Pesan disimpan, last_message_at diperbarui, dan pengirim dianggap sudah membaca percakapannya
  private async insertMessage(
    manager: EntityManager,
    conversation: Conversation,
    input: { senderId: string; kind: MessageKind; body: string; tripId?: string; bookingId?: string; side: Side },
  ): Promise<ConversationMessage> {
    const message = await manager.getRepository(ConversationMessage).save(
      manager.getRepository(ConversationMessage).create({
        conversationId: conversation.id,
        senderId: input.senderId,
        kind: input.kind,
        body: input.body,
        tripId: input.tripId ?? null,
        bookingId: input.bookingId ?? null,
      }),
    );
    await manager
      .getRepository(Conversation)
      .update(
        { id: conversation.id },
        input.side === 'TOURIST'
          ? { lastMessageAt: message.createdAt, touristLastReadAt: message.createdAt }
          : { lastMessageAt: message.createdAt, bureauLastReadAt: message.createdAt },
      );
    return message;
  }

  // Hanya dua pihak percakapan yang boleh mengakses. Bukan peserta -> 403.
  private async requireParticipant(manager: EntityManager, conversationId: string, userId: string, lock = false) {
    const conversation = await manager.getRepository(Conversation).findOne({
      where: { id: conversationId },
      relations: { bureau: true },
      ...(lock ? { lock: { mode: 'pessimistic_write', tables: ['conversations'] } } : {}),
    });
    if (!conversation) throw new AppException(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, 'Percakapan tidak ditemukan');

    const side: Side | null = conversation.touristId === userId ? 'TOURIST' : conversation.bureau?.userId === userId ? 'BUREAU' : null;
    if (!side) throw new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, 'Anda bukan peserta percakapan ini');
    return { conversation, side };
  }
}
