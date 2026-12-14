import { HttpException, HttpStatus, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { SkipThrottle } from '@nestjs/throttler';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Namespace, Socket } from 'socket.io';
import { DataSource } from 'typeorm';
import { ChatService } from './chat.service.js';
import { JoinChatDto, SendMessageDto, WsSendMessageDto } from './dto/chat.dto.js';
import type { JwtPayload } from '../auth/interfaces/jwt-payload.interface.js';
import { User } from '../user/entities/user.entity.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { validationExceptionFactory } from '../common/utils/validation-exception.factory.js';

// Anti-spam: maksimal 30 pesan per menit per pengguna (sama dengan batas REST)
const MAX_MESSAGES_PER_MINUTE = 30;
const WINDOW_MS = 60_000;

const roomConversation = (conversationId: string) => `conversation:${conversationId}`;
// Satu room per pengguna: dipakai untuk mengetahui pengguna sedang online dan untuk mengirim ke semua perangkatnya
const roomUser = (userId: string) => `user:${userId}`;

interface SocketUser {
  id: string;
  email: string;
  role: UserRole;
  // Waktu kedaluwarsa access token (detik, epoch). Lewat dari ini -> client harus login ulang / refresh token
  tokenExp: number;
}

type Ack<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; errors?: unknown } };

// Event:
//   Client -> Server : chat:join, message:send, message:read
//   Server -> Client : message:new, message:read
// ThrottlerGuard bawaan hanya untuk HTTP, jadi dilewati; pembatasan pesan dilakukan manual (consumeQuota).
@SkipThrottle()
@WebSocketGateway({ namespace: '/chat' })
export class ChatGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(ChatGateway.name);
  private readonly sendLog = new Map<string, number[]>();

  @WebSocketServer()
  server: Namespace;

  constructor(
    private readonly chatService: ChatService,
    private readonly jwtService: JwtService,
    private readonly dataSource: DataSource,
  ) {}

  // ===================== AUTENTIKASI SAAT HANDSHAKE =====================
  afterInit(namespace: Namespace) {
    namespace.use((socket, next) => {
      this.authenticate(socket).then(
        (user) => {
          socket.data.user = user;
          next();
        },
        (error: Error) => next(error),
      );
    });
  }

  handleConnection(client: Socket) {
    // Semua perangkat milik satu pengguna masuk ke room pribadinya
    void client.join(roomUser((client.data.user as SocketUser).id));
  }

  private async authenticate(socket: Socket): Promise<SocketUser> {
    // Token boleh lewat auth.token (Flutter / socket.io-client) atau header Authorization (Postman)
    const authToken = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
    const header = socket.handshake.headers.authorization;
    const [type, headerToken] = header?.split(' ') ?? [];
    const token = typeof authToken === 'string' && authToken ? authToken.replace(/^Bearer\s+/i, '') : type === 'Bearer' ? headerToken : undefined;
    if (!token) throw new Error('UNAUTHORIZED: token tidak ada');

    let payload: JwtPayload & { exp: number };
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload & { exp: number }>(token);
    } catch {
      throw new Error('UNAUTHORIZED: token tidak valid atau sudah kedaluwarsa');
    }

    // Sama seperti AuthGuard: akun HARUS masih ada & aktif di database. Role diambil dari database.
    const user = await this.loadActiveUser(payload.sub);
    if (!user) throw new Error('ACCOUNT_INACTIVE: akun tidak aktif atau sudah dihapus');
    if (user.role !== UserRole.WISATAWAN && user.role !== UserRole.BIRO) {
      throw new Error('FORBIDDEN: chat hanya untuk Wisatawan dan Biro');
    }
    return { id: user.id, email: user.email, role: user.role, tokenExp: payload.exp };
  }

  private loadActiveUser(userId: string) {
    return this.dataSource
      .getRepository(User)
      .findOne({ where: { id: userId, isActive: true }, select: { id: true, email: true, role: true, isActive: true } });
  }

  // ===================== EVENT: client -> server =====================
  @SubscribeMessage('chat:join')
  onJoin(@ConnectedSocket() client: Socket, @MessageBody() body: unknown) {
    return this.run(client, async (user) => {
      const dto = await this.parse(JoinChatDto, body);
      // Hanya dua pihak percakapan yang boleh masuk room (cegah IDOR)
      await this.chatService.assertParticipant(user.id, dto.conversationId);
      await client.join(roomConversation(dto.conversationId));
      return { conversationId: dto.conversationId };
    });
  }

  @SubscribeMessage('message:send')
  onSend(@ConnectedSocket() client: Socket, @MessageBody() body: unknown) {
    return this.run(client, async (user) => {
      const dto = await this.parse(WsSendMessageDto, body);
      return await this.deliver(user.id, dto.conversationId, { body: dto.body });
    });
  }

  @SubscribeMessage('message:read')
  onRead(@ConnectedSocket() client: Socket, @MessageBody() body: unknown) {
    return this.run(client, async (user) => {
      const dto = await this.parse(JoinChatDto, body);
      const { readAt, otherUserId } = await this.chatService.markReadAt(user.id, dto.conversationId);
      const payload = { conversationId: dto.conversationId, readerId: user.id, readAt };
      // Beri tahu lawan bicara (room percakapan + semua perangkatnya), kecuali socket pembaca sendiri
      client.to(roomConversation(dto.conversationId)).to(roomUser(otherUserId)).emit('message:read', payload);
      return payload;
    });
  }

  // ===================== KIRIM PESAN (dipakai WebSocket DAN REST) =====================
  // 1) batas 30 pesan/menit  2) simpan lewat ChatService (satu transaksi)
  // 3) setelah tersimpan, siarkan message:new  4) notifikasi CHAT_NEW hanya jika penerima OFFLINE
  async deliver(userId: string, conversationId: string, dto: SendMessageDto) {
    this.consumeQuota(userId);

    const { message, recipientId } = await this.chatService.sendMessage(userId, conversationId, dto, {
      shouldNotify: async (recipient) => !(await this.isOnline(recipient)),
    });

    // Dikirim setelah transaksi selesai (COMMIT), supaya tidak ada pesan "hantu" jika penyimpanan gagal
    this.server?.to(roomConversation(conversationId)).to(roomUser(recipientId)).emit('message:new', message);
    return message;
  }

  private async isOnline(userId: string): Promise<boolean> {
    if (!this.server) return false;
    return (await this.server.in(roomUser(userId)).fetchSockets()).length > 0;
  }

  private consumeQuota(userId: string) {
    const now = Date.now();
    const recent = (this.sendLog.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= MAX_MESSAGES_PER_MINUTE) {
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        ErrorCode.TOO_MANY_REQUESTS,
        `Terlalu banyak pesan. Maksimal ${MAX_MESSAGES_PER_MINUTE} pesan per menit`,
      );
    }
    recent.push(now);
    this.sendLog.set(userId, recent);

    // Bersihkan catatan pengguna lama supaya memori tidak membengkak
    if (this.sendLog.size > 5000) {
      for (const [id, times] of this.sendLog) {
        if (times.every((t) => now - t >= WINDOW_MS)) this.sendLog.delete(id);
      }
    }
  }

  // ===================== bantu =====================
  // Setiap event: cek token belum kedaluwarsa + akun masih aktif, lalu jalankan; error dibalas lewat acknowledgement
  private async run<T>(client: Socket, handler: (user: SocketUser) => Promise<T>): Promise<Ack<T>> {
    try {
      const user = client.data.user as SocketUser | undefined;
      if (!user) throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED, 'Silakan login terlebih dahulu');
      if (user.tokenExp * 1000 <= Date.now()) {
        throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHORIZED, 'Token kedaluwarsa. Perbarui token lalu sambungkan ulang');
      }
      if (!(await this.loadActiveUser(user.id))) {
        // Putus SETELAH acknowledgement terkirim (jika langsung diputus, client tidak menerima alasannya)
        setTimeout(() => client.disconnect(true), 100);
        throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.ACCOUNT_INACTIVE, 'Akun tidak aktif atau sudah dihapus');
      }
      return { ok: true, data: await handler(user) };
    } catch (error) {
      return this.toAck(error);
    }
  }

  private toAck(error: unknown): Ack<never> {
    if (error instanceof HttpException) {
      const response = error.getResponse();
      const body = typeof response === 'object' ? (response as { errorCode?: string; message?: string; errors?: unknown }) : { message: String(response) };
      return { ok: false, error: { code: body.errorCode ?? ErrorCode.INTERNAL_ERROR, message: body.message ?? error.message, errors: body.errors } };
    }
    this.logger.error(error instanceof Error ? error.stack : String(error));
    return { ok: false, error: { code: ErrorCode.INTERNAL_ERROR, message: 'Terjadi kesalahan pada server' } };
  }

  // Validasi payload dengan aturan class-validator yang sama seperti REST (ValidationPipe tidak berlaku di WebSocket)
  private async parse<T extends object>(cls: new () => T, body: unknown): Promise<T> {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new AppException(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_ERROR, 'Payload harus berupa objek JSON');
    }
    const instance = plainToInstance(cls, body);
    const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length > 0) throw validationExceptionFactory(errors);
    return instance;
  }
}
