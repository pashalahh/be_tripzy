import { HttpStatus, type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'net';
import { io as connect, type Socket } from 'socket.io-client';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { ChatGateway } from './chat.gateway.js';
import { ChatService } from './chat.service.js';
import { ChatIoAdapter } from './chat-io.adapter.js';
import { AppException } from '../common/exceptions/app.exception.js';
import { ErrorCode } from '../common/constants/error-code.constant.js';
import { UserRole } from '../user/enums/user-role.enum.js';

const CONV = '11111111-1111-4111-8111-111111111111';
const U_TOURIST = { id: 'u-tourist', email: 't@mail.com', role: UserRole.WISATAWAN, isActive: true };
const U_BUREAU = { id: 'u-bureau', email: 'b@mail.com', role: UserRole.BIRO, isActive: true };

describe('ChatGateway (Socket.IO, tanpa database)', () => {
  let app: INestApplication;
  let url: string;
  let jwt: JwtService;
  let gateway: ChatGateway;
  const sockets: Socket[] = [];
  let users: Record<string, typeof U_TOURIST | undefined>;

  const chatService = {
    assertParticipant: vi.fn(),
    sendMessage: vi.fn(),
    markReadAt: vi.fn(),
  };
  const dataSource = {
    getRepository: () => ({ findOne: ({ where }: { where: { id: string } }) => Promise.resolve(users[where.id] ?? null) }),
  };

  const tokenFor = (id: string, expiresIn: number | string = '5m') => jwt.signAsync({ sub: id }, { expiresIn: expiresIn as never });
  const open = async (id: string, opts: { token?: string } = {}) => {
    const token = opts.token ?? (await tokenFor(id));
    const socket = connect(`${url}/chat`, { auth: { token }, transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', reject);
    });
    return socket;
  };
  const ask = <T = any>(socket: Socket, event: string, payload: unknown) => socket.timeout(2000).emitWithAck(event, payload) as Promise<T>;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        ChatGateway,
        { provide: ChatService, useValue: chatService },
        { provide: DataSource, useValue: dataSource },
        { provide: JwtService, useValue: new JwtService({ secret: 'rahasia-tes-rahasia-tes-rahasia-tes-123' }) },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useWebSocketAdapter(new ChatIoAdapter(app));
    await app.listen(0);
    url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    jwt = module.get(JwtService);
    gateway = module.get(ChatGateway);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    // Catatan anti-spam dikosongkan agar tiap tes mulai dari nol
    (gateway as unknown as { sendLog: Map<string, number[]> }).sendLog.clear();
    users = { [U_TOURIST.id]: U_TOURIST, [U_BUREAU.id]: U_BUREAU };
    chatService.assertParticipant.mockResolvedValue(undefined);
    chatService.sendMessage.mockImplementation(async (userId: string, conversationId: string, dto: { body: string }, opts: { shouldNotify?: (r: string) => Promise<boolean> }) => {
      const recipientId = userId === U_TOURIST.id ? U_BUREAU.id : U_TOURIST.id;
      await opts.shouldNotify?.(recipientId);
      return { recipientId, message: { id: 'm-1', conversationId, senderId: userId, kind: 'TEXT', body: dto.body, createdAt: new Date().toISOString() } };
    });
  });

  afterEach(() => {
    while (sockets.length) sockets.pop()?.disconnect();
  });

  afterAll(async () => {
    await app.close();
  });

  // ---------- handshake ----------
  it('tanpa token ditolak', async () => {
    const socket = connect(`${url}/chat`, { transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    const err = await new Promise<Error>((resolve) => socket.on('connect_error', resolve));
    expect(err.message).toContain('UNAUTHORIZED');
  });

  it('token palsu ditolak', async () => {
    await expect(open(U_TOURIST.id, { token: 'bukan.jwt.valid' })).rejects.toThrow(/UNAUTHORIZED/);
  });

  it('akun nonaktif (isActive=false) ditolak meski token valid', async () => {
    users[U_TOURIST.id] = { ...U_TOURIST, isActive: false };
    users[U_TOURIST.id] = undefined; // repository memfilter isActive: true -> tidak ditemukan
    await expect(open(U_TOURIST.id)).rejects.toThrow(/ACCOUNT_INACTIVE/);
  });

  it('role ADMIN ditolak', async () => {
    users['u-admin'] = { id: 'u-admin', email: 'a@mail.com', role: UserRole.ADMIN, isActive: true };
    await expect(open('u-admin')).rejects.toThrow(/FORBIDDEN/);
  });

  it('token lewat header Authorization (cara Postman) juga diterima', async () => {
    const token = await tokenFor(U_TOURIST.id);
    const socket = connect(`${url}/chat`, { extraHeaders: { Authorization: `Bearer ${token}` }, transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', reject);
    });
    expect(socket.connected).toBe(true);
  });

  // ---------- chat:join ----------
  it('chat:join sukses untuk peserta', async () => {
    const socket = await open(U_TOURIST.id);
    const ack = await ask(socket, 'chat:join', { conversationId: CONV });
    expect(ack).toEqual({ ok: true, data: { conversationId: CONV } });
    expect(chatService.assertParticipant).toHaveBeenCalledWith(U_TOURIST.id, CONV);
  });

  it('chat:join ditolak 403 untuk bukan peserta (anti-IDOR)', async () => {
    chatService.assertParticipant.mockRejectedValue(new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, 'Anda bukan peserta percakapan ini'));
    const socket = await open(U_TOURIST.id);
    const ack = await ask(socket, 'chat:join', { conversationId: CONV });
    expect(ack).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });

  it('chat:join: ID bukan UUID -> VALIDATION_ERROR', async () => {
    const socket = await open(U_TOURIST.id);
    const ack = await ask(socket, 'chat:join', { conversationId: '1 OR 1=1' });
    expect(ack).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
  });

  // ---------- message:send ----------
  it('message:send: tersimpan, ack ok, lawan bicara yang sudah join menerima message:new, tanpa notifikasi', async () => {
    const tourist = await open(U_TOURIST.id);
    const bureau = await open(U_BUREAU.id);
    await ask(bureau, 'chat:join', { conversationId: CONV });
    const received = new Promise<any>((resolve) => bureau.once('message:new', resolve));

    const ack = await ask(tourist, 'message:send', { conversationId: CONV, body: '  Halo Biro  ' });

    expect(ack).toMatchObject({ ok: true, data: { id: 'm-1', body: 'Halo Biro', senderId: U_TOURIST.id } });
    expect(await received).toMatchObject({ body: 'Halo Biro', conversationId: CONV });
    // penerima online -> shouldNotify false
    const shouldNotify = chatService.sendMessage.mock.calls[0][3].shouldNotify as (id: string) => Promise<boolean>;
    expect(await shouldNotify(U_BUREAU.id)).toBe(false);
  });

  it('penerima OFFLINE -> shouldNotify true (notifikasi CHAT_NEW dibuat)', async () => {
    const tourist = await open(U_TOURIST.id);
    await ask(tourist, 'message:send', { conversationId: CONV, body: 'Halo' });
    const shouldNotify = chatService.sendMessage.mock.calls[0][3].shouldNotify as (id: string) => Promise<boolean>;
    expect(await shouldNotify(U_BUREAU.id)).toBe(true);
  });

  it('message:send: teks kosong / >1000 karakter ditolak', async () => {
    const socket = await open(U_TOURIST.id);
    expect(await ask(socket, 'message:send', { conversationId: CONV, body: '   ' })).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    expect(await ask(socket, 'message:send', { conversationId: CONV, body: 'a'.repeat(1001) })).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    expect(await ask(socket, 'message:send', { conversationId: CONV, body: 'a'.repeat(1000) })).toMatchObject({ ok: true });
    expect(chatService.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('message:send: kolom tak dikenal ditolak (whitelist)', async () => {
    const socket = await open(U_TOURIST.id);
    const ack = await ask(socket, 'message:send', { conversationId: CONV, body: 'hi', senderId: 'orang-lain' });
    expect(ack).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
  });

  it('anti-spam: pesan ke-31 dalam semenit -> 429', async () => {
    const socket = await open(U_TOURIST.id);
    for (let i = 0; i < 30; i++) {
      expect(await ask(socket, 'message:send', { conversationId: CONV, body: `p${i}` })).toMatchObject({ ok: true });
    }
    expect(await ask(socket, 'message:send', { conversationId: CONV, body: 'ke-31' })).toMatchObject({ ok: false, error: { code: 'TOO_MANY_REQUESTS' } });
  });

  it('Biro nonaktif (read-only): error dari service diteruskan lewat ack', async () => {
    chatService.sendMessage.mockRejectedValue(new AppException(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, 'Percakapan ini sudah tidak dapat digunakan'));
    const socket = await open(U_TOURIST.id);
    expect(await ask(socket, 'message:send', { conversationId: CONV, body: 'halo' })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });

  it('akun dinonaktifkan setelah terhubung: event berikutnya ditolak dan koneksi diputus', async () => {
    const socket = await open(U_TOURIST.id);
    users[U_TOURIST.id] = undefined;
    const closed = new Promise<void>((resolve) => socket.on('disconnect', () => resolve()));
    expect(await ask(socket, 'message:send', { conversationId: CONV, body: 'halo' })).toMatchObject({ ok: false, error: { code: 'ACCOUNT_INACTIVE' } });
    await closed;
    expect(chatService.sendMessage).not.toHaveBeenCalled();
  });

  it('token kedaluwarsa setelah terhubung: event ditolak', async () => {
    const socket = await open(U_TOURIST.id, { token: await tokenFor(U_TOURIST.id, 1) });
    await new Promise((r) => setTimeout(r, 1300));
    expect(await ask(socket, 'chat:join', { conversationId: CONV })).toMatchObject({ ok: false, error: { code: 'UNAUTHORIZED' } });
  });

  // ---------- message:read ----------
  it('message:read: lawan bicara menerima message:read berisi waktu baca', async () => {
    const readAt = new Date('2026-12-11T10:00:00.000Z');
    chatService.markReadAt.mockResolvedValue({ readAt, otherUserId: U_TOURIST.id });
    const tourist = await open(U_TOURIST.id);
    const bureau = await open(U_BUREAU.id);
    const received = new Promise<any>((resolve) => tourist.once('message:read', resolve));

    const ack = await ask(bureau, 'message:read', { conversationId: CONV });

    expect(ack).toMatchObject({ ok: true });
    expect(await received).toEqual({ conversationId: CONV, readerId: U_BUREAU.id, readAt: readAt.toISOString() });
  });
});
