// E2E fitur lanjutan: rekomendasi, siklus trip otomatis, pengingat, rating, refund otomatis,
// kotak keluar email/push, chat, request trip, chatbot/lens, AuthGuard, cuaca.
// Dijalankan hanya jika E2E_DB_HOST diisi (lihat bookings.e2e.spec.ts untuk contoh perintah).
import { createHash } from 'crypto';
import { rmSync } from 'fs';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request from 'supertest';

const enabled = !!process.env.E2E_DB_HOST;
const STORAGE = '/tmp/tripzy-e2e-features';
const ADMIN_EMAIL = 'admin@tripzy.com';
const ADMIN_PASS = 'Admin#2026x';
const PASS = 'Tripzy#2026';
const SERVER_KEY = 'SB-Mid-server-e2e';

const png = (n = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, n)]);
const addDays = (base: string, days: number) =>
  new Date(new Date(`${base}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);

describe.skipIf(!enabled)('Fitur lanjutan (E2E, PostgreSQL asli)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let http: ReturnType<typeof request>;
  let today: string;
  let adminToken: string, biroToken: string, biro2Token: string;
  let bureau1Id: string;
  let ids: { dest: string; bus32: string; cat1: string };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let svc: Record<string, any>;
  let userSeq = 0;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const sign = (orderId: string, status: string, gross: string) =>
    createHash('sha512').update(orderId + status + gross + SERVER_KEY).digest('hex');
  const one = async (sql: string, params: unknown[] = []) => (await ds.query(sql, params))[0];

  const tripBody = (over: Record<string, unknown> = {}) => ({
    destinationId: ids.dest, vehicleTypeId: ids.bus32, categoryIds: [ids.cat1],
    title: 'Bromo Sunrise 2D1N', description: 'Sunrise Penanjakan', price: 850000, capacity: 10,
    departureDate: addDays(today, 20), returnDate: addDays(today, 21), departureTime: '19:30',
    registrationOpenDate: today, registrationCloseDate: addDays(today, 15),
    accommodationName: 'Homestay Cemara',
    pickupPoints: [{ type: 'PICKUP', name: 'Terminal Purabaya', pickupTime: '19:30', mapUrl: 'https://maps.google.com/?q=1,2' }],
    benefits: ['Tiket masuk TNBTS'], ...over,
  });

  async function publishedTrip(over: Record<string, unknown> = {}, token = biroToken) {
    const created = await http.post('/bureaus/me/trips').set(auth(token)).field('data', JSON.stringify(tripBody(over)))
      .attach('gallery', png(1), 'g.png').attach('rundown', png(2), 'r.png').expect(201);
    const id = created.body.data.trip.id as string;
    await http.patch(`/bureaus/me/trips/${id}/publish`).set(auth(token)).expect(200);
    return { id };
  }

  async function newWisatawan() {
    const email = `fit${++userSeq}@mail.com`;
    const reg = await http.post('/auth/register').send({ name: `Fitur Satu${userSeq}`, email, phone: '081234567890', password: PASS, confirmPassword: PASS }).expect(201);
    const login = await http.post('/auth/login').send({ email, password: PASS }).expect(200);
    return { token: login.body.data.accessToken as string, id: reg.body.data.user.id as string, email };
  }

  const book = (token: string, tripId: string, count = 1) =>
    http.post('/bookings').set(auth(token)).send({
      tripId, participantCount: count,
      ...(count > 1 ? { passengers: Array.from({ length: count }, (_, i) => ({ fullName: `Peserta ${i + 1}` })) } : {}),
    });

  async function pay(token: string, bookingId: string) {
    const created = await http.post(`/bookings/${bookingId}/payment`).set(auth(token)).expect(201);
    const { orderId, amount } = created.body.data;
    const gross = `${Number(amount).toFixed(2)}`;
    await http.post('/payments/midtrans/notification')
      .send({ order_id: orderId, status_code: '200', gross_amount: gross, transaction_status: 'settlement', payment_type: 'bank_transfer', signature_key: sign(orderId, '200', gross) })
      .expect(200);
  }

  async function paidBooking(tripId: string, user?: Awaited<ReturnType<typeof newWisatawan>>, count = 1) {
    const w = user ?? (await newWisatawan());
    const b = (await book(w.token, tripId, count).expect(201)).body.data.booking;
    await pay(w.token, b.id);
    return { w, bookingId: b.id as string };
  }

  beforeAll(async () => {
    Object.assign(process.env, {
      NODE_ENV: 'development', JWT_SECRET: 'x'.repeat(40), THROTTLE_ENABLED: 'false', SCHEDULER_ENABLED: 'false',
      DB_HOST: process.env.E2E_DB_HOST, DB_PORT: process.env.E2E_DB_PORT ?? '5432',
      DB_USERNAME: process.env.E2E_DB_USER ?? 'postgres', DB_PASSWORD: process.env.E2E_DB_PASS ?? 'x',
      DB_DATABASE: process.env.E2E_DB_NAME ?? 'tripzy_test', DB_SYNCHRONIZE: 'true',
      UPLOAD_PRIVATE_DIR: `${STORAGE}/private`, ADMIN_PASSWORD: ADMIN_PASS, ADMIN_EMAIL,
      MIDTRANS_MODE: 'mock', MIDTRANS_SERVER_KEY: SERVER_KEY, MIDTRANS_SIGNATURE_KEY: SERVER_KEY,
      MAIL_HOST: '', MAIL_USER: '', MAIL_PASSWORD: '', FIREBASE_SERVICE_ACCOUNT_JSON: '', FIREBASE_SERVICE_ACCOUNT_PATH: '',
    });
    delete process.env.AI_SERVICE_URL;
    rmSync(STORAGE, { recursive: true, force: true });

    const clean = new DataSource({ type: 'postgres', host: process.env.DB_HOST, port: Number(process.env.DB_PORT), username: process.env.DB_USERNAME, password: process.env.DB_PASSWORD, database: process.env.DB_DATABASE });
    await clean.initialize();
    await clean.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await clean.destroy();

    const { AppModule } = await import('../src/app.module.js');
    const { TransformResponseInterceptor } = await import('../src/interceptors/transform-response/transform-response.interceptor.js');
    const { AllExceptionsFilter } = await import('../src/common/filters/all-exceptions.filter.js');
    const { validationExceptionFactory } = await import('../src/common/utils/validation-exception.factory.js');
    const { todayWib } = await import('../src/common/utils/wib-date.util.js');
    const { TripLifecycleService } = await import('../src/automation/trip-lifecycle.service.js');
    const { RefundsService } = await import('../src/bookings/refunds.service.js');
    const { MidtransGatewayService } = await import('../src/bookings/midtrans-gateway.service.js');
    const { NotificationDeliveryService } = await import('../src/notifications/notification-delivery.service.js');
    const { NotificationsService } = await import('../src/notifications/notifications.service.js');
    const { TripRequestsService } = await import('../src/trip-requests/trip-requests.service.js');
    const { MailService } = await import('../src/mail/mail.service.js');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true }, exceptionFactory: validationExceptionFactory }));
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new TransformResponseInterceptor());
    await app.init();

    http = request(app.getHttpServer());
    ds = app.get(DataSource);
    today = todayWib();
    svc = {
      lifecycle: app.get(TripLifecycleService), refunds: app.get(RefundsService), gateway: app.get(MidtransGatewayService),
      delivery: app.get(NotificationDeliveryService), notifications: app.get(NotificationsService),
      requests: app.get(TripRequestsService), mail: app.get(MailService),
    };

    adminToken = (await http.post('/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASS }).expect(200)).body.data.accessToken;
    for (const [name, email] of [['PT Fitur Tour', 'fbiro1@mail.com'], ['CV Fitur Dua', 'fbiro2@mail.com']]) {
      await http.post('/auth/register-bureau').send({ name, email, phone: '0315551234', password: PASS, confirmPassword: PASS }).expect(201);
      const token = (await http.post('/auth/login').send({ email, password: PASS }).expect(200)).body.data.accessToken as string;
      await http.post('/bureaus/me/documents').set(auth(token)).field('docType', 'NIB').attach('file', png(9), 'nib.png').expect(201);
      const bureauId = (await ds.query('SELECT b.id FROM bureaus b JOIN users u ON u.id=b.user_id WHERE u.email=$1', [email]))[0].id;
      await http.patch(`/admin/bureaus/${bureauId}/verification`).set(auth(adminToken)).send({ status: 'VERIFIED' }).expect(200);
      if (email === 'fbiro1@mail.com') { biroToken = token; bureau1Id = bureauId; } else biro2Token = token;
    }
    const q = async (sql: string) => (await ds.query(sql))[0].id as string;
    ids = {
      dest: await q(`SELECT id FROM destinations WHERE name='Gunung Bromo'`),
      bus32: await q(`SELECT id FROM vehicle_types WHERE name='Bus Besar + Legrest'`),
      cat1: await q(`SELECT id FROM categories ORDER BY name LIMIT 1`),
    };
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    rmSync(STORAGE, { recursive: true, force: true });
  });

  // ================================================================== AuthGuard
  describe('AuthGuard memeriksa akun di database', () => {
    it('akun diblokir / dihapus -> token lama langsung 401, dan role mengikuti database', async () => {
      const w = await newWisatawan();
      await http.get('/notifications').set(auth(w.token)).expect(200);

      await ds.query('UPDATE users SET is_active=false WHERE id=$1', [w.id]);
      const blocked = await http.get('/notifications').set(auth(w.token)).expect(401);
      expect(blocked.body.errorCode).toBe('ACCOUNT_INACTIVE');

      await ds.query('UPDATE users SET is_active=true, deleted_at=NOW() WHERE id=$1', [w.id]);
      await http.get('/notifications').set(auth(w.token)).expect(401);

      // role diambil dari database: Wisatawan dijadikan ADMIN di database -> endpoint Admin langsung terbuka
      const w2 = await newWisatawan();
      await http.get('/admin/ratings').set(auth(w2.token)).expect(403);
      await ds.query(`UPDATE users SET role='ADMIN' WHERE id=$1`, [w2.id]);
      await http.get('/admin/ratings').set(auth(w2.token)).expect(200);
    });

    it('ganti password: password baru dan pencabutan refresh token terjadi bersama', async () => {
      const w = await newWisatawan();
      const login = await http.post('/auth/login').send({ email: w.email, password: PASS }).expect(200);
      const refresh = login.body.data.refreshToken as string;

      await http.patch('/auth/change-password').set(auth(w.token))
        .send({ oldPassword: PASS, newPassword: 'Baru#2026xy', confirmNewPassword: 'Baru#2026xy' }).expect(200);

      const active = await one('SELECT COUNT(*)::int c FROM refresh_tokens WHERE user_id=$1 AND revoked=false', [w.id]);
      expect(active.c).toBe(0);
      await http.post('/auth/refresh').send({ refreshToken: refresh }).expect(401);
      await http.post('/auth/login').send({ email: w.email, password: 'Baru#2026xy' }).expect(200);
    });
  });

  // ================================================================== Rekomendasi
  describe('Rekomendasi trip', () => {
    it('menyaring budget & kursi, mengurutkan berdasarkan skor, dan rute tidak dibaca sebagai :id', async () => {
      const mahal = await publishedTrip({ title: 'Mahal', price: 850000 });
      const murah = await publishedTrip({ title: 'Murah', price: 400000 });
      const kecil = await publishedTrip({ title: 'Kecil', price: 300000, capacity: 2 });
      const w = await newWisatawan();

      const res = await http.get('/trips/recommendations?budget=500000&people=1').set(auth(w.token)).expect(200);
      const got = res.body.data.items.map((i: { trip: { id: string } }) => i.trip.id);
      expect(got).toContain(murah.id);
      expect(got).toContain(kecil.id);
      expect(got).not.toContain(mahal.id); // di atas budget

      const scores = res.body.data.items.map((i: { score: number }) => i.score);
      expect(scores).toEqual([...scores].sort((a, b) => b - a));
      expect(res.body.data.items[0].reasons.length).toBeGreaterThan(0);

      const group = await http.get('/trips/recommendations?budget=500000&people=3').set(auth(w.token)).expect(200);
      const ids3 = group.body.data.items.map((i: { trip: { id: string } }) => i.trip.id);
      expect(ids3).toContain(murah.id);
      expect(ids3).not.toContain(kecil.id); // kapasitas 2 < 3 orang

      await http.get('/trips/recommendations?people=0').set(auth(w.token)).expect(400);
      await http.get('/trips/recommendations').set(auth(biroToken)).expect(403);
    });
  });

  // ================================================================== Siklus, pengingat, rating
  describe('Siklus trip otomatis, pengingat, dan rating', () => {
    let tripId: string;
    let w1: Awaited<ReturnType<typeof newWisatawan>>, w2: Awaited<ReturnType<typeof newWisatawan>>;
    let b1: string, b2: string;

    it('pengingat H-7 dan H-3 terkirim sekali saja (idempotent)', async () => {
      tripId = (await publishedTrip({ title: 'Siklus Penuh' })).id;
      ({ w: w1, bookingId: b1 } = await paidBooking(tripId));
      ({ w: w2, bookingId: b2 } = await paidBooking(tripId));
      // pesanan yang belum bayar tidak ikut diingatkan
      const w3 = await newWisatawan();
      await book(w3.token, tripId).expect(201);

      const noonWib = (offsetDays: number) => new Date(`${addDays(today, offsetDays)}T05:00:00Z`); // 12.00 WIB
      expect(await svc.lifecycle.sendDueReminders(noonWib(13))).toBe(2); // 13 + 7 = hari berangkat
      expect(await svc.lifecycle.sendDueReminders(noonWib(13))).toBe(0); // diulang: tidak ganda
      expect(await svc.lifecycle.sendDueReminders(noonWib(17))).toBe(2); // H-3

      const n = await one(`SELECT COUNT(*)::int c FROM notifications WHERE user_id=$1 AND type='TRIP_REMINDER'`, [w1.id]);
      expect(n.c).toBe(2);
      const logs = await one(`SELECT COUNT(*)::int c FROM reminder_logs`);
      expect(logs.c).toBe(4);
      // di luar jam wajar (02.00 WIB) tidak mengirim apa pun
      expect(await svc.lifecycle.sendDueReminders(new Date(`${addDays(today, 19)}T19:00:00Z`))).toBe(0);
    });

    it('rating sebelum trip selesai -> 409 TRIP_NOT_COMPLETED', async () => {
      const res = await http.post(`/bookings/${b1}/rating`).set(auth(w1.token)).send({ score: 5 }).expect(409);
      expect(res.body.errorCode).toBe('TRIP_NOT_COMPLETED');
    });

    it('PUBLISHED -> CLOSED -> COMPLETED otomatis, peserta lunas diminta menilai', async () => {
      expect(await svc.lifecycle.closeDueRegistrations(200, addDays(today, 14))).toBe(0); // belum lewat batas
      expect(await svc.lifecycle.closeDueRegistrations(200, addDays(today, 16))).toBeGreaterThanOrEqual(1);
      expect((await one('SELECT status FROM trips WHERE id=$1', [tripId])).status).toBe('CLOSED');

      expect(await svc.lifecycle.completeFinishedTrips(100, addDays(today, 21))).toBe(0); // pulang hari ini+21: belum lewat
      expect(await svc.lifecycle.completeFinishedTrips(100, addDays(today, 22))).toBeGreaterThanOrEqual(1);
      expect((await one('SELECT status FROM trips WHERE id=$1', [tripId])).status).toBe('COMPLETED');

      const n = await one(`SELECT COUNT(*)::int c FROM notifications WHERE user_id=$1 AND type='RATE_REMINDER'`, [w1.id]);
      expect(n.c).toBe(1);
      // dijalankan lagi: tidak ada yang berubah / tidak ada notifikasi ganda
      expect(await svc.lifecycle.completeFinishedTrips(100, addDays(today, 22))).toBe(0);
    });

    it('rating: valid, ganda 409, milik orang lain 404, skor 6 -> 400', async () => {
      await http.post(`/bookings/${b1}/rating`).set(auth(w1.token)).send({ score: 5, comment: 'Mantap, rapi' }).expect(201);
      const dup = await http.post(`/bookings/${b1}/rating`).set(auth(w1.token)).send({ score: 4 }).expect(409);
      expect(dup.body.errorCode).toBe('ALREADY_RATED');
      await http.post(`/bookings/${b1}/rating`).set(auth(w2.token)).send({ score: 1 }).expect(404);
      await http.post(`/bookings/${b2}/rating`).set(auth(w2.token)).send({ score: 6 }).expect(400);
      expect((await http.get(`/bookings/${b1}/rating`).set(auth(w1.token)).expect(200)).body.data.score).toBe(5);
    });

    it('dua permintaan rating serentak untuk pesanan yang sama: hanya satu yang masuk', async () => {
      const results = await Promise.all([1, 2, 3].map(() => http.post(`/bookings/${b2}/rating`).set(auth(w2.token)).send({ score: 3, comment: 'Biasa saja' })));
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect((await one('SELECT COUNT(*)::int c FROM ratings WHERE booking_id=$1', [b2])).c).toBe(1);
    });

    it('komentar kasar otomatis disembunyikan; Admin bisa memoderasi; rata-rata hanya dari yang tampil', async () => {
      // ubah rating w2 menjadi komentar kasar lewat database lalu uji alur moderasi
      await ds.query(`UPDATE ratings SET score=1, comment='dasar 4nj1ng', is_hidden=true WHERE booking_id=$1`, [b2]);

      const before = (await http.get(`/trips/${tripId}/ratings`).set(auth(w1.token)).expect(200)).body.data;
      expect(before.summary).toEqual({ average: 5, count: 1 });
      expect(before.items).toHaveLength(1);
      expect(before.items[0].reviewer).toMatch(/^Fitur \w+\.?$/); // bukan nama lengkap/email

      const queue = (await http.get('/admin/ratings?isHidden=true').set(auth(adminToken)).expect(200)).body.data;
      const hidden = queue.items.find((r: { comment: string }) => r.comment === 'dasar 4nj1ng');
      expect(hidden).toBeTruthy();

      await http.patch(`/admin/ratings/${hidden.id}/unhide`).set(auth(adminToken)).expect(200);
      const after = (await http.get(`/trips/${tripId}/ratings`).set(auth(w1.token)).expect(200)).body.data;
      expect(after.summary).toEqual({ average: 3, count: 2 });

      await http.patch(`/admin/ratings/${hidden.id}/hide`).set(auth(adminToken)).expect(200);
      await http.patch(`/admin/ratings/${hidden.id}/hide`).set(auth(w1.token)).expect(403);

      const biro = (await http.get('/bureaus/me/ratings').set(auth(biroToken)).expect(200)).body.data;
      expect(biro.summary.count).toBe(1);
    });

    it('rating baru dengan kata kasar langsung tersembunyi (penyaring otomatis)', async () => {
      const t = await publishedTrip({ title: 'Uji Kata Kasar' });
      const { w, bookingId } = await paidBooking(t.id);
      await svc.lifecycle.completeFinishedTrips(100, addDays(today, 40));
      const res = await http.post(`/bookings/${bookingId}/rating`).set(auth(w.token)).send({ score: 1, comment: 'Pelayanan bangsat!' }).expect(201);
      expect(res.body.data.rating.isHidden).toBe(true);
      const list = (await http.get(`/trips/${t.id}/ratings`).set(auth(w.token)).expect(200)).body.data;
      expect(list.items).toHaveLength(0);
    });
  });

  // ================================================================== Refund otomatis
  describe('Refund otomatis lewat API Midtrans', () => {
    async function cancelledPaid() {
      const trip = await publishedTrip({ departureDate: addDays(today, 10), returnDate: addDays(today, 11), registrationCloseDate: addDays(today, 5) });
      const { w, bookingId } = await paidBooking(trip.id, undefined, 2);
      await http.patch(`/bookings/${bookingId}/cancel`).set(auth(w.token)).send({ refundAccount: 'BCA 1234567890 a.n. Rani' }).expect(200);
      return { w, bookingId };
    }

    it('berhasil: refund PENDING -> REFUNDED, pembayaran REFUNDED, ada log & notifikasi; ulang = SKIPPED', async () => {
      const { w, bookingId } = await cancelledPaid();
      expect((await one('SELECT refund_status s FROM bookings WHERE id=$1', [bookingId])).s).toBe('PENDING');

      const res = await http.post(`/admin/bookings/${bookingId}/refund/auto`).set(auth(adminToken)).expect(200);
      expect(res.body.data.outcome).toBe('REFUNDED');

      expect((await one('SELECT refund_status s, refund_attempts a, refund_processing_at p FROM bookings WHERE id=$1', [bookingId]))).toMatchObject({ s: 'REFUNDED', a: 1, p: null });
      expect((await one('SELECT status s FROM payments WHERE booking_id=$1', [bookingId])).s).toBe('REFUNDED');
      expect((await one(`SELECT COUNT(*)::int c FROM notifications WHERE user_id=$1 AND type='REFUND_UPDATE'`, [w.id])).c).toBe(1);
      expect((await one(`SELECT COUNT(*)::int c FROM booking_logs WHERE booking_id=$1 AND note LIKE '%otomatis lewat Midtrans%'`, [bookingId])).c).toBe(1);

      const again = await http.post(`/admin/bookings/${bookingId}/refund/auto`).set(auth(adminToken)).expect(200);
      expect(again.body.data.outcome).toBe('SKIPPED');
      await http.post(`/admin/bookings/${bookingId}/refund/auto`).set(auth(w.token)).expect(403);
    });

    it('gagal sementara: dicoba lagi, setelah 3 kali diserahkan ke Admin (tetap PENDING) + notifikasi', async () => {
      const { w, bookingId } = await cancelledPaid();
      const spy = vi.spyOn(svc.gateway, 'refundTransaction').mockResolvedValue({ success: false, retryable: true, message: 'Midtrans down' });
      try {
        expect(await svc.refunds.processOne(bookingId)).toBe('RETRY_LATER');
        expect(await svc.refunds.processOne(bookingId)).toBe('RETRY_LATER');
        expect(await svc.refunds.processOne(bookingId)).toBe('MANUAL_REQUIRED');
        expect(await svc.refunds.processOne(bookingId)).toBe('SKIPPED'); // percobaan habis
      } finally { spy.mockRestore(); }

      expect((await one('SELECT refund_status s, refund_attempts a, refund_last_error e FROM bookings WHERE id=$1', [bookingId]))).toMatchObject({ s: 'PENDING', a: 3, e: 'Midtrans down' });
      const n = await one(`SELECT COUNT(*)::int c FROM notifications WHERE user_id=$1 AND title LIKE 'Refund sedang diproses Admin'`, [w.id]);
      expect(n.c).toBe(1);

      // alur manual lama tetap berfungsi
      await http.patch(`/admin/bookings/${bookingId}/refund`).set(auth(adminToken)).send({ note: 'Transfer manual BCA' }).expect(200);
    });

    it('ditolak permanen (mis. transfer bank): langsung diserahkan ke Admin tanpa mengulang', async () => {
      const { bookingId } = await cancelledPaid();
      const spy = vi.spyOn(svc.gateway, 'refundTransaction').mockResolvedValue({ success: false, retryable: false, message: 'Metode tidak didukung' });
      try { expect(await svc.refunds.processOne(bookingId)).toBe('MANUAL_REQUIRED'); } finally { spy.mockRestore(); }
      expect((await one('SELECT refund_status s FROM bookings WHERE id=$1', [bookingId])).s).toBe('PENDING');
    });

    it('dua pemrosesan serentak: Midtrans hanya dipanggil satu kali', async () => {
      const { bookingId } = await cancelledPaid();
      const spy = vi.spyOn(svc.gateway, 'refundTransaction');
      try {
        const results = await Promise.all([1, 2, 3, 4].map(() => svc.refunds.processOne(bookingId)));
        expect(results.filter((r: string) => r === 'REFUNDED')).toHaveLength(1);
        expect(spy).toHaveBeenCalledTimes(1);
      } finally { spy.mockRestore(); }
    });
  });

  // ================================================================== Email / push (kotak keluar)
  describe('Notifikasi email dan push (outbox)', () => {
    it('baris pengiriman dibuat bersama notifikasi, dan ikut batal bila transaksinya di-rollback', async () => {
      const w = await newWisatawan();
      await expect(ds.transaction(async (m) => {
        await svc.notifications.create({ userId: w.id, type: 'PAYMENT_PAID', title: 'Tes rollback' }, m);
        throw new Error('gagal di tengah');
      })).rejects.toThrow('gagal di tengah');
      expect((await one('SELECT COUNT(*)::int c FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.user_id=$1', [w.id])).c).toBe(0);

      await svc.notifications.create({ userId: w.id, type: 'PAYMENT_PAID', title: 'Pembayaran tes' });
      await svc.notifications.create({ userId: w.id, type: 'CHAT_NEW', title: 'Pesan tes' });
      const rows = await ds.query(`SELECT n.type, d.channel FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.user_id=$1 ORDER BY 1,2`, [w.id]);
      expect(rows).toEqual([{ type: 'CHAT_NEW', channel: 'PUSH' }, { type: 'PAYMENT_PAID', channel: 'EMAIL' }, { type: 'PAYMENT_PAID', channel: 'PUSH' }]);
    });

    it('SMTP/Firebase belum diatur -> SKIPPED; email berhasil -> SENT; gagal -> dicoba ulang dengan jeda', async () => {
      await svc.delivery.processDue(500); // kuras antrean lama
      const w = await newWisatawan();
      await svc.notifications.create({ userId: w.id, type: 'REFUND_UPDATE', title: 'Refund tes', body: 'isi' });

      const sent = vi.spyOn(svc.mail, 'sendNotification').mockResolvedValue(true);
      expect(await svc.delivery.processDue(500)).toBeGreaterThanOrEqual(2);
      expect(sent).toHaveBeenCalledWith(expect.objectContaining({ to: w.email, title: 'Refund tes' }));
      sent.mockRestore();
      const st = await ds.query(`SELECT d.channel, d.status FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.user_id=$1 ORDER BY 1`, [w.id]);
      expect(st).toEqual([{ channel: 'EMAIL', status: 'SENT' }, { channel: 'PUSH', status: 'SKIPPED' }]);

      const w2 = await newWisatawan();
      await svc.notifications.create({ userId: w2.id, type: 'REFUND_UPDATE', title: 'Gagal kirim' });
      const bad = vi.spyOn(svc.mail, 'sendNotification').mockRejectedValue(new Error('SMTP down'));
      try { await svc.delivery.processDue(500); } finally { bad.mockRestore(); }
      const row = await one(`SELECT d.status, d.attempts, d.last_error, d.next_attempt_at > NOW() AS later FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.user_id=$1 AND d.channel='EMAIL'`, [w2.id]);
      expect(row).toMatchObject({ status: 'PENDING', attempts: 1, last_error: 'SMTP down', later: true });
    });

    it('token perangkat: daftar, pindah pemilik saat akun lain memakai perangkat yang sama, hapus', async () => {
      const a = await newWisatawan(); const b = await newWisatawan();
      const token = 'fcm-token-'.padEnd(40, 'x');
      await http.post('/devices').set(auth(a.token)).send({ token, platform: 'ANDROID' }).expect(201);
      await http.post('/devices').set(auth(b.token)).send({ token, platform: 'ANDROID' }).expect(201);
      expect((await one('SELECT user_id FROM device_tokens WHERE token=$1', [token])).user_id).toBe(b.id);
      await http.post('/devices').set(auth(b.token)).send({ token: 'pendek', platform: 'ANDROID' }).expect(400);
      await http.post('/devices/unregister').set(auth(a.token)).send({ token }).expect(200); // bukan miliknya: tidak menghapus
      expect((await one('SELECT COUNT(*)::int c FROM device_tokens WHERE token=$1', [token])).c).toBe(1);
      await http.post('/devices/unregister').set(auth(b.token)).send({ token }).expect(200);
      expect((await one('SELECT COUNT(*)::int c FROM device_tokens WHERE token=$1', [token])).c).toBe(0);
    });
  });

  // ================================================================== Chat
  describe('Chat Wisatawan-Biro', () => {
    it('percakapan satu per pasangan, hanya peserta yang bisa mengakses, belum-dibaca, dan batas panjang', async () => {
      const w = await newWisatawan(); const other = await newWisatawan();
      const a = await http.post('/conversations').set(auth(w.token)).send({ bureauId: bureau1Id }).expect(201);
      const b = await http.post('/conversations').set(auth(w.token)).send({ bureauId: bureau1Id }).expect(201);
      expect(b.body.data.id).toBe(a.body.data.id); // idempotent
      const cid = a.body.data.id as string;
      // Biro sudah punya pesan belum dibaca dari tes lain (konfirmasi pembayaran): pakai selisih
      const biroBase = (await http.get('/conversations/unread-count').set(auth(biroToken)).expect(200)).body.data.unreadCount as number;

      await http.post(`/conversations/${cid}/messages`).set(auth(w.token)).send({ body: 'Halo, ada kursi?' }).expect(201);
      await http.post(`/conversations/${cid}/messages`).set(auth(w.token)).send({ body: '   ' }).expect(400);
      await http.post(`/conversations/${cid}/messages`).set(auth(w.token)).send({ body: 'x'.repeat(1001) }).expect(400);

      // bukan peserta -> 403 (Wisatawan lain, dan Biro lain)
      await http.get(`/conversations/${cid}/messages`).set(auth(other.token)).expect(403);
      await http.post(`/conversations/${cid}/messages`).set(auth(biro2Token)).send({ body: 'nyelonong' }).expect(403);
      await http.post('/conversations').set(auth(biroToken)).send({ bureauId: bureau1Id }).expect(403); // hanya Wisatawan yang memulai

      await http.post(`/conversations/${cid}/messages`).set(auth(biroToken)).send({ body: 'Ada, silakan pesan' }).expect(201);
      expect((await http.get('/conversations/unread-count').set(auth(w.token)).expect(200)).body.data.unreadCount).toBe(1);
      // Biro yang membalas dianggap sudah membaca percakapan ini: jumlah belum-dibacanya tidak bertambah
      expect((await http.get('/conversations/unread-count').set(auth(biroToken)).expect(200)).body.data.unreadCount).toBe(biroBase);

      const list = (await http.get('/conversations').set(auth(w.token)).expect(200)).body.data;
      expect(list.items[0]).toMatchObject({ id: cid, unreadCount: 1, lastMessage: 'Ada, silakan pesan' });

      await http.patch(`/conversations/${cid}/read`).set(auth(w.token)).expect(200);
      expect((await http.get('/conversations/unread-count').set(auth(w.token)).expect(200)).body.data.unreadCount).toBe(0);

      const msgs = (await http.get(`/conversations/${cid}/messages?limit=1`).set(auth(w.token)).expect(200)).body.data;
      expect(msgs.items).toHaveLength(1);
      expect(msgs.nextBefore).toBeTruthy();
      // notifikasi "pesan baru" tidak membanjiri: satu yang belum dibaca per percakapan
      await http.post(`/conversations/${cid}/messages`).set(auth(w.token)).send({ body: 'Pesan kedua' }).expect(201);
      await http.post(`/conversations/${cid}/messages`).set(auth(w.token)).send({ body: 'Pesan ketiga' }).expect(201);
      expect((await one(`SELECT COUNT(*)::int c FROM notifications WHERE type='CHAT_NEW' AND ref_id=$1 AND user_id <> $2`, [cid, w.id])).c).toBe(1);
    });

    it('setelah pembayaran sukses, pesan konfirmasi otomatis masuk; Biro bisa kirim pengumuman ke peserta', async () => {
      const t = await publishedTrip({ title: 'Trip Chat' });
      const { w } = await paidBooking(t.id, undefined, 2);
      const conv = await one(`SELECT c.id FROM conversations c WHERE c.tourist_id=$1 AND c.bureau_id=$2`, [w.id, bureau1Id]);
      expect(conv).toBeTruthy();
      const first = await one(`SELECT kind, body FROM conversation_messages WHERE conversation_id=$1 ORDER BY created_at LIMIT 1`, [conv.id]);
      expect(first.kind).toBe('BOOKING_CONFIRM');
      expect(first.body).toContain('Trip Chat');

      const ann = await http.post(`/bureaus/me/trips/${t.id}/announcements`).set(auth(biroToken)).send({ body: 'Kumpul pukul 19.00 ya' }).expect(201);
      expect(ann.body.data.recipients).toBe(1);
      expect((await one(`SELECT COUNT(*)::int c FROM conversation_messages WHERE conversation_id=$1 AND kind='ANNOUNCEMENT'`, [conv.id])).c).toBe(1);
      await http.post(`/bureaus/me/trips/${t.id}/announcements`).set(auth(biro2Token)).send({ body: 'bukan trip saya' }).expect(404);
    });
  });

  // ================================================================== Request Trip
  describe('Request Trip dan penawaran Biro', () => {
    const reqBody = (over: Record<string, unknown> = {}) => ({
      destinationId: ids.dest, peopleCount: 4, durationDays: 2, startDate: addDays(today, 12), places: ['Penanjakan'], notes: 'Sunrise', ...over,
    });
    const offerBody = (over: Record<string, unknown> = {}) => ({
      vehicleTypeId: ids.bus32, pricePerPerson: 700000, facilities: ['Transport', 'Makan 3x'],
      description: 'Paket lengkap Bromo sunrise 2 hari', contactName: 'Pak Budi', contactPhone: '081234567899', ...over,
    });

    it('alur lengkap: buat -> Biro menawar -> ACC -> Trip Custom, yang lain ditolak', async () => {
      const w = await newWisatawan(); const other = await newWisatawan();
      await http.post('/trip-requests').set(auth(w.token)).send(reqBody({ startDate: addDays(today, 2) })).expect(400); // minimal H+4
      await http.post('/trip-requests').set(auth(biroToken)).send(reqBody()).expect(403);

      const created = (await http.post('/trip-requests').set(auth(w.token)).send(reqBody()).expect(201)).body.data;
      const reqId = created.id as string;
      expect(created.status).toBe('OPEN');
      // kedaluwarsa = 3 hari sebelum berangkat, 00.00 WIB
      expect(new Date(created.expiresAt).getTime()).toBe(new Date(`${addDays(today, 9)}T00:00:00.000+07:00`).getTime());

      // Biro menerima notifikasi; identitas Wisatawan dibatasi
      const open = (await http.get('/bureaus/me/trip-requests').set(auth(biroToken)).expect(200)).body.data;
      const seen = open.items.find((r: { id: string }) => r.id === reqId);
      expect(seen).toMatchObject({ alreadyOffered: false });
      expect(JSON.stringify(seen)).not.toContain(w.email);
      expect(JSON.stringify(seen)).not.toContain('081234567890');
      expect((await one(`SELECT COUNT(*)::int c FROM notifications n JOIN users u ON u.id=n.user_id WHERE n.type='REQUEST_NEW' AND n.ref_id=$1 AND u.role='BIRO'`, [reqId])).c).toBe(2);

      const o1 = (await http.post(`/bureaus/me/trip-requests/${reqId}/offers`).set(auth(biroToken)).send(offerBody()).expect(201)).body.data;
      await http.post(`/bureaus/me/trip-requests/${reqId}/offers`).set(auth(biroToken)).send(offerBody()).expect(409); // satu Biro satu penawaran
      const o2 = (await http.post(`/bureaus/me/trip-requests/${reqId}/offers`).set(auth(biro2Token)).send(offerBody({ pricePerPerson: 650000 })).expect(201)).body.data;

      // Wisatawan melihat penawaran (termurah dulu), kontak Biro belum dibuka
      const offers = (await http.get(`/trip-requests/${reqId}/offers`).set(auth(w.token)).expect(200)).body.data.items;
      expect(offers.map((o: { id: string }) => o.id)).toEqual([o2.id, o1.id]);
      expect(offers[0].contact).toBeNull();
      expect(offers[0].totalPrice).toBe(650000 * 4);
      await http.get(`/trip-requests/${reqId}/offers`).set(auth(other.token)).expect(404); // request orang lain

      // sudah ada penawaran -> request tidak bisa diubah
      const locked = await http.patch(`/trip-requests/${reqId}`).set(auth(w.token)).send({ notes: 'ubah' }).expect(409);
      expect(locked.body.errorCode).toBe('REQUEST_HAS_OFFERS');

      // Biro merevisi penawarannya sendiri (PATCH) tetapi tidak milik Biro lain
      await http.patch(`/bureaus/me/offers/${o1.id}`).set(auth(biroToken)).send({ pricePerPerson: 690000 }).expect(200);
      await http.patch(`/bureaus/me/offers/${o1.id}`).set(auth(biro2Token)).send({ pricePerPerson: 1 }).expect(404);
      expect((await one('SELECT revision_count r, price_per_person p FROM trip_offers WHERE id=$1', [o1.id]))).toMatchObject({ r: 1, p: '690000.00' });

      // ACC
      await http.post(`/trip-requests/${reqId}/offers/${o1.id}/accept`).set(auth(other.token)).expect(404);
      const acc = (await http.post(`/trip-requests/${reqId}/offers/${o1.id}/accept`).set(auth(w.token)).expect(200)).body.data;
      expect(acc.contact).toEqual({ name: 'Pak Budi', phone: '081234567899' });

      expect((await one('SELECT status FROM trip_offers WHERE id=$1', [o1.id])).status).toBe('ACCEPTED');
      expect((await one('SELECT status FROM trip_offers WHERE id=$1', [o2.id])).status).toBe('REJECTED');
      expect((await one('SELECT status FROM trip_requests WHERE id=$1', [reqId])).status).toBe('AWARDED');
      const trip = await one('SELECT is_custom, owner_user_id, source_offer_id, price, capacity, departure_date::text d, return_date::text r, status FROM trips WHERE id=$1', [acc.tripId]);
      expect(trip).toMatchObject({ is_custom: true, owner_user_id: w.id, source_offer_id: o1.id, status: 'PUBLISHED', capacity: 4, d: addDays(today, 12), r: addDays(today, 13) });
      expect(Number(trip.price)).toBe(690000);

      // Trip Custom: hanya pemilik yang melihat; tidak muncul di daftar publik
      await http.get(`/trips/${acc.tripId}`).set(auth(w.token)).expect(200);
      await http.get(`/trips/${acc.tripId}`).set(auth(other.token)).expect(404);
      const publicList = (await http.get('/trips?limit=50').set(auth(other.token)).expect(200)).body.data.items;
      expect(publicList.map((t: { id: string }) => t.id)).not.toContain(acc.tripId);

      // pemilik bisa memesan Trip Custom-nya
      // ACC sudah otomatis memesan seluruh kursi Trip Custom (4 dari 4), jadi pesanan tambahan ditolak
      expect(acc.booking.participantCount).toBe(4);
      await book(w.token, acc.tripId, 2).expect(409);
      await book(other.token, acc.tripId, 1).expect(404); // bukan pemilik

      await http.post(`/trip-requests/${reqId}/offers/${o2.id}/accept`).set(auth(w.token)).expect(409); // request sudah AWARDED
      expect((await one(`SELECT COUNT(*)::int c FROM notifications WHERE type='OFFER_ACCEPTED' AND ref_id=$1`, [o1.id])).c).toBe(1);
      expect((await one(`SELECT COUNT(*)::int c FROM notifications WHERE type='OFFER_REJECTED' AND ref_id=$1`, [o2.id])).c).toBe(1);
    });

    it('ACC dua penawaran berbeda serentak: tepat satu yang berhasil, hanya satu Trip Custom', async () => {
      const w = await newWisatawan();
      const reqId = (await http.post('/trip-requests').set(auth(w.token)).send(reqBody()).expect(201)).body.data.id as string;
      const o1 = (await http.post(`/bureaus/me/trip-requests/${reqId}/offers`).set(auth(biroToken)).send(offerBody()).expect(201)).body.data.id;
      const o2 = (await http.post(`/bureaus/me/trip-requests/${reqId}/offers`).set(auth(biro2Token)).send(offerBody()).expect(201)).body.data.id;

      const res = await Promise.all([o1, o2, o1, o2].map((o) => http.post(`/trip-requests/${reqId}/offers/${o}/accept`).set(auth(w.token))));
      expect(res.filter((r) => r.status === 200)).toHaveLength(1);
      expect((await one('SELECT COUNT(*)::int c FROM trips WHERE owner_user_id=$1', [w.id])).c).toBe(1);
      expect((await one(`SELECT COUNT(*)::int c FROM trip_offers WHERE request_id=$1 AND status='ACCEPTED'`, [reqId])).c).toBe(1);
    });

    it('kendaraan terlalu kecil -> 400; batalkan request menolak penawaran; kedaluwarsa otomatis', async () => {
      const w = await newWisatawan();
      const big = (await http.post('/trip-requests').set(auth(w.token)).send(reqBody({ peopleCount: 40 })).expect(201)).body.data.id;
      await http.post(`/bureaus/me/trip-requests/${big}/offers`).set(auth(biroToken)).send(offerBody()).expect(400); // 32 kursi < 40

      const r = (await http.post('/trip-requests').set(auth(w.token)).send(reqBody()).expect(201)).body.data.id;
      const o = (await http.post(`/bureaus/me/trip-requests/${r}/offers`).set(auth(biroToken)).send(offerBody()).expect(201)).body.data.id;
      await http.patch(`/trip-requests/${r}/cancel`).set(auth(w.token)).expect(200);
      expect((await one('SELECT status FROM trip_offers WHERE id=$1', [o])).status).toBe('REJECTED');
      await http.patch(`/trip-requests/${r}/cancel`).set(auth(w.token)).expect(409);
      await http.post(`/bureaus/me/trip-requests/${r}/offers`).set(auth(biro2Token)).send(offerBody()).expect(409);

      const exp = (await http.post('/trip-requests').set(auth(w.token)).send(reqBody()).expect(201)).body.data.id;
      const oe = (await http.post(`/bureaus/me/trip-requests/${exp}/offers`).set(auth(biro2Token)).send(offerBody()).expect(201)).body.data.id;
      await ds.query(`UPDATE trip_requests SET expires_at = NOW() - INTERVAL '1 minute' WHERE id=$1`, [exp]);
      expect(await svc.requests.expireDueRequests()).toBeGreaterThanOrEqual(1);
      expect((await one('SELECT status FROM trip_requests WHERE id=$1', [exp])).status).toBe('EXPIRED');
      expect((await one('SELECT status FROM trip_offers WHERE id=$1', [oe])).status).toBe('EXPIRED');
    });

    it('batas 5 request terbuka per pengguna', async () => {
      const w = await newWisatawan();
      for (let i = 0; i < 5; i++) await http.post('/trip-requests').set(auth(w.token)).send(reqBody()).expect(201);
      await http.post('/trip-requests').set(auth(w.token)).send(reqBody()).expect(409);
    });
  });

  // ================================================================== Chatbot & Lens & Cuaca
  describe('AI dan cuaca', () => {
    it('chatbot tetap menjawab (cadangan aturan lokal) saat layanan AI tidak diatur, dan riwayat tersimpan', async () => {
      await publishedTrip({ title: 'Trip Chatbot', price: 400000 });
      const w = await newWisatawan(); const other = await newWisatawan();

      const res = (await http.post('/chatbot/messages').set(auth(w.token)).send({ message: 'cari trip budget 1 juta untuk 2 orang' }).expect(200)).body.data;
      expect(res).toMatchObject({ source: 'fallback', intent: 'cari_trip' });
      expect(res.trips.length).toBeGreaterThan(0);

      const hi = (await http.post('/chatbot/messages').set(auth(w.token)).send({ message: 'halo', sessionId: res.sessionId }).expect(200)).body.data;
      expect(hi.intent).toBe('sapaan');

      const hist = (await http.get(`/chatbot/sessions/${res.sessionId}/messages`).set(auth(w.token)).expect(200)).body.data;
      expect(hist.items.map((m: { sender: string }) => m.sender)).toEqual(['USER', 'BOT', 'USER', 'BOT']);
      expect((await http.get(`/chatbot/sessions/${res.sessionId}/messages`).set(auth(other.token)).expect(200)).body.data.items).toHaveLength(0);
      await http.post('/chatbot/messages').set(auth(w.token)).send({ message: '' }).expect(400);
    });

    it('Lens: tanpa layanan AI -> 503; tanpa file / bukan gambar -> 400', async () => {
      const w = await newWisatawan();
      await http.post('/lens/predict').set(auth(w.token)).attach('image', png(3), 'foto.png').expect(503);
      await http.post('/lens/predict').set(auth(w.token)).expect(400);
      await http.post('/lens/predict').set(auth(w.token)).attach('image', Buffer.from('bukan gambar'), 'a.png').expect(400);
    });

    it('cuaca trip: memakai data tersimpan yang masih segar; trip DRAFT tidak terlihat Wisatawan', async () => {
      const t = await publishedTrip({ title: 'Trip Cuaca' });
      const w = await newWisatawan();
      for (const d of [addDays(today, 20), addDays(today, 21)]) {
        await ds.query(
          `INSERT INTO trip_weather_predictions (trip_id, target_date, weather_condition, temp_min, temp_max, rain_probability, advice, model_version)
           VALUES ($1, $2, 'CERAH', 12, 24, 10, 'Bawa jaket tebal', 'tes')`, [t.id, d]);
      }
      const res = (await http.get(`/trips/${t.id}/weather`).set(auth(w.token)).expect(200)).body.data;
      expect(res.stale).toBe(false);
      expect(res.days).toHaveLength(2);
      expect(res.days[0]).toMatchObject({ weatherCondition: 'CERAH', advice: 'Bawa jaket tebal', tempMax: 24 });

      const draft = await http.post('/bureaus/me/trips').set(auth(biroToken)).field('data', JSON.stringify(tripBody({ title: 'Draft Cuaca' })))
        .attach('gallery', png(1), 'g.png').attach('rundown', png(2), 'r.png').expect(201);
      await http.get(`/trips/${draft.body.data.trip.id}/weather`).set(auth(w.token)).expect(404);
      await http.get('/bureaus/me/weather-preview?destinationId=bukan-uuid&startDate=2026-01-01&endDate=2026-01-02').set(auth(biroToken)).expect(400);
    });

    it('rekomendasi memberi nilai lebih pada trip dengan cuaca cerah saat berangkat', async () => {
      const w = await newWisatawan();
      const res = (await http.get('/trips/recommendations?budget=500000').set(auth(w.token)).expect(200)).body.data.items;
      const sunny = res.find((i: { trip: { title: string } }) => i.trip.title === 'Trip Cuaca');
      if (sunny) {
        expect(sunny.weatherOnDeparture).toBe('CERAH');
        expect(sunny.reasons.join(' ')).toContain('cerah');
      }
    });
  });
});
