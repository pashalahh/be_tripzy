// E2E Chat real-time (Socket.IO, namespace /chat) dengan PostgreSQL asli. Dijalankan hanya jika E2E_DB_HOST diisi:
//   E2E_DB_HOST=127.0.0.1 E2E_DB_PORT=5433 E2E_DB_USER=... E2E_DB_PASS=... E2E_DB_NAME=tripzy_test npx vitest run test/chat-ws.e2e.spec.ts
import { rmSync } from 'fs';
import type { AddressInfo } from 'net';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request from 'supertest';
import { io as connect, type Socket } from 'socket.io-client';

const enabled = !!process.env.E2E_DB_HOST;
const STORAGE = '/tmp/tripzy-e2e-chatws';
const ADMIN_EMAIL = 'admin@tripzy.com';
const ADMIN_PASS = 'Admin#2026x';
const PASS = 'Tripzy#2026';
const png = (n = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, n)]);

describe.skipIf(!enabled)('Chat real-time WebSocket (E2E, PostgreSQL asli)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let http: ReturnType<typeof request>;
  let url: string;
  let adminToken: string;
  let biro: { token: string; id: string; userId: string };
  let seq = 0;
  const sockets: Socket[] = [];

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const open = async (token: string) => {
    const s = connect(`${url}/chat`, { auth: { token }, transports: ['websocket'], reconnection: false });
    sockets.push(s);
    await new Promise<void>((res, rej) => { s.on('connect', () => res()); s.on('connect_error', rej); });
    return s;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ask = (s: Socket, event: string, payload: unknown) => s.timeout(3000).emitWithAck(event, payload) as Promise<any>;
  const once = <T = unknown>(s: Socket, event: string) => new Promise<T>((res) => s.once(event, res));

  async function newWisatawan() {
    const email = `ws${++seq}@mail.com`;
    const reg = await http.post('/auth/register').send({ name: `Wisata WS${seq}`, email, phone: '081234567890', password: PASS, confirmPassword: PASS }).expect(201);
    const login = await http.post('/auth/login').send({ email, password: PASS }).expect(200);
    return { token: login.body.data.accessToken as string, id: reg.body.data.user.id as string };
  }
  const startConversation = async (token: string) =>
    (await http.post('/conversations').set(auth(token)).send({ bureauId: biro.id }).expect(201)).body.data.id as string;
  const chatNewCount = async (userId: string) =>
    (await ds.query(`SELECT COUNT(*)::int AS n FROM notifications WHERE user_id=$1 AND type='CHAT_NEW'`, [userId]))[0].n as number;

  beforeAll(async () => {
    Object.assign(process.env, {
      NODE_ENV: 'development', JWT_SECRET: 'x'.repeat(40), THROTTLE_ENABLED: 'false', SCHEDULER_ENABLED: 'false', MIDTRANS_MODE: 'mock',
      DB_HOST: process.env.E2E_DB_HOST, DB_PORT: process.env.E2E_DB_PORT ?? '5432',
      DB_USERNAME: process.env.E2E_DB_USER ?? 'postgres', DB_PASSWORD: process.env.E2E_DB_PASS ?? 'x',
      DB_DATABASE: process.env.E2E_DB_NAME ?? 'tripzy_test', DB_SYNCHRONIZE: 'true',
      UPLOAD_PRIVATE_DIR: `${STORAGE}/private`, ADMIN_PASSWORD: ADMIN_PASS, ADMIN_EMAIL,
    });
    delete process.env.AI_SERVICE_URL;
    rmSync(STORAGE, { recursive: true, force: true });

    const clean = new DataSource({ type: 'postgres', host: process.env.DB_HOST, port: Number(process.env.DB_PORT), username: process.env.DB_USERNAME, password: process.env.DB_PASSWORD, database: process.env.DB_DATABASE });
    await clean.initialize();
    await clean.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await clean.destroy();

    const { AppModule } = await import('../src/app.module.js');
    const { ChatIoAdapter } = await import('../src/chat/chat-io.adapter.js');
    const { TransformResponseInterceptor } = await import('../src/interceptors/transform-response/transform-response.interceptor.js');
    const { AllExceptionsFilter } = await import('../src/common/filters/all-exceptions.filter.js');
    const { validationExceptionFactory } = await import('../src/common/utils/validation-exception.factory.js');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true }, exceptionFactory: validationExceptionFactory }));
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new TransformResponseInterceptor());
    app.useWebSocketAdapter(new ChatIoAdapter(app));
    await app.listen(0); // WebSocket butuh server yang benar-benar mendengarkan port
    url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    http = request(url);
    ds = app.get(DataSource);

    adminToken = (await http.post('/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASS }).expect(200)).body.data.accessToken;
    const email = 'wsbiro@mail.com';
    await http.post('/auth/register-bureau').send({ name: 'PT WS Tour', email, phone: '0315551234', password: PASS, confirmPassword: PASS }).expect(201);
    const token = (await http.post('/auth/login').send({ email, password: PASS }).expect(200)).body.data.accessToken as string;
    await http.post('/bureaus/me/documents').set(auth(token)).field('docType', 'NIB').attach('file', png(9), 'nib.png').expect(201);
    const row = (await ds.query('SELECT b.id, b.user_id FROM bureaus b JOIN users u ON u.id=b.user_id WHERE u.email=$1', [email]))[0];
    await http.patch(`/admin/bureaus/${row.id}/verification`).set(auth(adminToken)).send({ status: 'VERIFIED' }).expect(200);
    biro = { token, id: row.id, userId: row.user_id };
  }, 120_000);

  afterEach(() => { while (sockets.length) sockets.pop()?.disconnect(); });
  afterAll(async () => { await app?.close(); });

  it('handshake: tanpa token / token palsu / akun nonaktif ditolak', async () => {
    const w = await newWisatawan();
    await expect(open('palsu')).rejects.toThrow(/UNAUTHORIZED/);
    await ds.query('UPDATE users SET is_active=false WHERE id=$1', [w.id]);
    await expect(open(w.token)).rejects.toThrow(/ACCOUNT_INACTIVE/);
    await ds.query('UPDATE users SET is_active=true WHERE id=$1', [w.id]);
    await expect(open(w.token)).resolves.toBeTruthy();
  });

  it('chat:join: peserta berhasil, orang lain 403 (IDOR), percakapan tak ada 404', async () => {
    const w = await newWisatawan(); const intruder = await newWisatawan();
    const cid = await startConversation(w.token);
    expect((await ask(await open(w.token), 'chat:join', { conversationId: cid })).ok).toBe(true);
    expect((await ask(await open(biro.token), 'chat:join', { conversationId: cid })).ok).toBe(true);
    expect((await ask(await open(intruder.token), 'chat:join', { conversationId: cid })).error.code).toBe('FORBIDDEN');
    expect((await ask(await open(w.token), 'chat:join', { conversationId: '22222222-2222-4222-8222-222222222222' })).error.code).toBe('NOT_FOUND');
  });

  it('message:send: tersimpan di DB, lawan bicara online menerima message:new TANPA notifikasi CHAT_NEW', async () => {
    const w = await newWisatawan();
    const cid = await startConversation(w.token);
    const sw = await open(w.token); const sb = await open(biro.token);
    await ask(sw, 'chat:join', { conversationId: cid }); await ask(sb, 'chat:join', { conversationId: cid });
    const before = await chatNewCount(biro.userId);
    const incoming = once<{ body: string; senderId: string }>(sb, 'message:new');

    const ack = await ask(sw, 'message:send', { conversationId: cid, body: 'Halo, ada kursi?' });

    expect(ack).toMatchObject({ ok: true, data: { body: 'Halo, ada kursi?', senderId: w.id, conversationId: cid } });
    expect(await incoming).toMatchObject({ body: 'Halo, ada kursi?', senderId: w.id });
    expect((await ds.query('SELECT COUNT(*)::int AS n FROM conversation_messages WHERE conversation_id=$1', [cid]))[0].n).toBe(1);
    expect(await chatNewCount(biro.userId)).toBe(before);
  });

  it('penerima OFFLINE -> notifikasi CHAT_NEW dibuat (hanya satu selama belum dibaca)', async () => {
    const w = await newWisatawan();
    const cid = await startConversation(w.token);
    const sw = await open(w.token);
    const before = await chatNewCount(biro.userId);
    await ask(sw, 'message:send', { conversationId: cid, body: 'Pesan 1' });
    await ask(sw, 'message:send', { conversationId: cid, body: 'Pesan 2' });
    expect(await chatNewCount(biro.userId)).toBe(before + 1);
  });

  it('message:read: lawan bicara menerima waktu baca, unread-count jadi 0', async () => {
    const w = await newWisatawan();
    const cid = await startConversation(w.token);
    const sw = await open(w.token); const sb = await open(biro.token);
    await ask(sw, 'chat:join', { conversationId: cid });
    await ask(sb, 'message:send', { conversationId: cid, body: 'Silakan pesan' });
    expect((await http.get('/conversations/unread-count').set(auth(w.token)).expect(200)).body.data.unreadCount).toBe(1);
    const readEvent = once<{ readerId: string; readAt: string }>(sb, 'message:read');
    await ask(sb, 'chat:join', { conversationId: cid });

    const ack = await ask(sw, 'message:read', { conversationId: cid });

    expect(ack.ok).toBe(true);
    expect(await readEvent).toMatchObject({ readerId: w.id });
    expect(new Date((await readEvent).readAt).getTime()).not.toBeNaN();
    expect((await http.get('/conversations/unread-count').set(auth(w.token)).expect(200)).body.data.unreadCount).toBe(0);
  });

  it('pesan dari REST juga sampai real-time ke lawan bicara', async () => {
    const w = await newWisatawan();
    const cid = await startConversation(w.token);
    const sb = await open(biro.token);
    await ask(sb, 'chat:join', { conversationId: cid });
    const incoming = once<{ body: string }>(sb, 'message:new');
    await http.post(`/conversations/${cid}/messages`).set(auth(w.token)).send({ body: 'Lewat REST' }).expect(201);
    expect(await incoming).toMatchObject({ body: 'Lewat REST' });
  });

  it('Biro nonaktif -> read-only: message:send ditolak FORBIDDEN', async () => {
    const w = await newWisatawan();
    const cid = await startConversation(w.token);
    const sw = await open(w.token);
    await ds.query('UPDATE users SET is_active=false WHERE id=$1', [biro.userId]);
    try {
      expect((await ask(sw, 'message:send', { conversationId: cid, body: 'halo' })).error.code).toBe('FORBIDDEN');
    } finally {
      await ds.query('UPDATE users SET is_active=true WHERE id=$1', [biro.userId]);
    }
  });

  it('anti-spam: pesan ke-31 dalam semenit ditolak 429', async () => {
    const w = await newWisatawan();
    const cid = await startConversation(w.token);
    const sw = await open(w.token);
    for (let i = 0; i < 30; i++) expect((await ask(sw, 'message:send', { conversationId: cid, body: `p${i}` })).ok).toBe(true);
    expect((await ask(sw, 'message:send', { conversationId: cid, body: 'ke-31' })).error.code).toBe('TOO_MANY_REQUESTS');
  });

  it('validasi: teks kosong dan >1000 karakter ditolak', async () => {
    const w = await newWisatawan();
    const cid = await startConversation(w.token);
    const sw = await open(w.token);
    expect((await ask(sw, 'message:send', { conversationId: cid, body: '   ' })).error.code).toBe('VALIDATION_ERROR');
    expect((await ask(sw, 'message:send', { conversationId: cid, body: 'a'.repeat(1001) })).error.code).toBe('VALIDATION_ERROR');
  });
});
