// Uji end-to-end Booking & Pembayaran: aplikasi NestJS sungguhan + PostgreSQL sungguhan.
// Dijalankan hanya jika E2E_DB_HOST diisi:
//   E2E_DB_HOST=127.0.0.1 E2E_DB_PORT=5433 E2E_DB_USER=... E2E_DB_PASS=... E2E_DB_NAME=tripzy_test npx vitest run test/bookings.e2e.spec.ts
// PERINGATAN: isi schema "public" database itu DIHAPUS di awal uji. Pakai database khusus uji!
//
// Bagian terpenting: "5 orang berebut 1 kursi" benar-benar diuji lewat 5 request HTTP serentak ke database asli.
import { createHash } from 'crypto';
import { rmSync } from 'fs';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request from 'supertest';

const enabled = !!process.env.E2E_DB_HOST;
const STORAGE = '/tmp/tripzy-e2e-bookings';
const ADMIN_EMAIL = 'admin@tripzy.com';
const ADMIN_PASS = 'Admin#2026x';
const PASS = 'Tripzy#2026';
const SERVER_KEY = 'SB-Mid-server-e2e';

const png = (n = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, n)]);
const addDays = (base: string, days: number) =>
  new Date(new Date(`${base}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);

describe.skipIf(!enabled)('Booking & Pembayaran (E2E, PostgreSQL asli)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let http: ReturnType<typeof request>;
  let today: string;
  let expiry: { expireDueBookings: () => Promise<number> };
  let ids: { dest: string; bus32: string; cat1: string };
  let adminToken: string, biroToken: string, biro2Token: string;
  let userSeq = 0;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const sign = (orderId: string, status: string, gross: string, key = SERVER_KEY) =>
    createHash('sha512').update(orderId + status + gross + key).digest('hex');

  const tripBody = (over: Record<string, unknown> = {}) => ({
    destinationId: ids.dest, vehicleTypeId: ids.bus32, categoryIds: [ids.cat1],
    title: 'Bromo Sunrise 2D1N', description: 'Sunrise Penanjakan', price: 850000, capacity: 10,
    departureDate: addDays(today, 20), returnDate: addDays(today, 21), departureTime: '19:30',
    registrationOpenDate: today, registrationCloseDate: addDays(today, 15),
    accommodationName: 'Homestay Cemara',
    pickupPoints: [{ type: 'PICKUP', name: 'Terminal Purabaya', pickupTime: '19:30', mapUrl: 'https://maps.google.com/?q=1,2' }],
    benefits: ['Tiket masuk TNBTS'], ...over,
  });

  // Membuat trip PUBLISHED lewat HTTP
  async function publishedTrip(over: Record<string, unknown> = {}, token = biroToken) {
    const created = await http.post('/bureaus/me/trips').set(auth(token)).field('data', JSON.stringify(tripBody(over)))
      .attach('gallery', png(1), 'g.png').attach('rundown', png(2), 'r.png').expect(201);
    const id = created.body.data.trip.id as string;
    await http.patch(`/bureaus/me/trips/${id}/publish`).set(auth(token)).expect(200);
    const detail = (await http.get(`/bureaus/me/trips/${id}`).set(auth(token)).expect(200)).body.data;
    return { id, pickupPointId: detail.pickupPoints[0].id as string };
  }

  async function newWisatawan(): Promise<{ token: string; id: string; email: string }> {
    const email = `wis${++userSeq}@mail.com`;
    const reg = await http.post('/auth/register').send({ name: `Wisatawan ${userSeq}`, email, phone: '081234567890', password: PASS, confirmPassword: PASS }).expect(201);
    const login = await http.post('/auth/login').send({ email, password: PASS }).expect(200);
    return { token: login.body.data.accessToken, id: reg.body.data.user.id, email };
  }

  const book = (token: string, tripId: string, count = 1, extra: Record<string, unknown> = {}) =>
    http.post('/bookings').set(auth(token)).send({ tripId, participantCount: count, ...extra });

  // Menandai pesanan lunas lewat webhook Midtrans palsu (tanda tangan asli)
  async function pay(token: string, bookingId: string) {
    const created = await http.post(`/bookings/${bookingId}/payment`).set(auth(token)).expect(201);
    const { orderId, amount } = created.body.data;
    const gross = `${Number(amount).toFixed(2)}`;
    await http.post('/payments/midtrans/notification')
      .send({ order_id: orderId, status_code: '200', gross_amount: gross, transaction_status: 'settlement', payment_type: 'bank_transfer', signature_key: sign(orderId, '200', gross) })
      .expect(200);
    return { orderId, gross };
  }

  const reserved = async (tripId: string) =>
    Number((await ds.query(
      `SELECT COALESCE(SUM(participant_count),0) s FROM bookings WHERE trip_id=$1 AND (status='PAID' OR (status='PENDING_PAYMENT' AND expires_at > NOW()))`, [tripId]))[0].s);

  beforeAll(async () => {
    Object.assign(process.env, {
      NODE_ENV: 'development', JWT_SECRET: 'x'.repeat(40), THROTTLE_ENABLED: 'false', SCHEDULER_ENABLED: 'false',
      MIDTRANS_MODE: 'mock', MIDTRANS_SERVER_KEY: SERVER_KEY, MIDTRANS_SIGNATURE_KEY: SERVER_KEY,
      DB_HOST: process.env.E2E_DB_HOST, DB_PORT: process.env.E2E_DB_PORT ?? '5432',
      DB_USERNAME: process.env.E2E_DB_USER ?? 'postgres', DB_PASSWORD: process.env.E2E_DB_PASS ?? 'x',
      DB_DATABASE: process.env.E2E_DB_NAME ?? 'tripzy_test', DB_SYNCHRONIZE: 'true',
      UPLOAD_PRIVATE_DIR: `${STORAGE}/private`, ADMIN_PASSWORD: ADMIN_PASS, ADMIN_EMAIL,
    });
    rmSync(STORAGE, { recursive: true, force: true });

    const clean = new DataSource({ type: 'postgres', host: process.env.DB_HOST, port: Number(process.env.DB_PORT), username: process.env.DB_USERNAME, password: process.env.DB_PASSWORD, database: process.env.DB_DATABASE });
    await clean.initialize();
    await clean.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await clean.destroy();

    const { AppModule } = await import('../src/app.module.js');
    const { TransformResponseInterceptor } = await import('../src/interceptors/transform-response/transform-response.interceptor.js');
    const { AllExceptionsFilter } = await import('../src/common/filters/all-exceptions.filter.js');
    const { validationExceptionFactory } = await import('../src/common/utils/validation-exception.factory.js');
    const { BookingExpiryService } = await import('../src/bookings/booking-expiry.service.js');
    const { todayWib } = await import('../src/common/utils/wib-date.util.js');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true }, exceptionFactory: validationExceptionFactory }));
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new TransformResponseInterceptor());
    await app.init();

    http = request(app.getHttpServer());
    ds = app.get(DataSource);
    expiry = app.get(BookingExpiryService);
    today = todayWib();

    adminToken = (await http.post('/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASS }).expect(200)).body.data.accessToken;
    for (const [name, email] of [['PT Wirawan Tour', 'biro1@mail.com'], ['CV Lain Tour', 'biro2@mail.com']]) {
      await http.post('/auth/register-bureau').send({ name, email, phone: '0315551234', password: PASS, confirmPassword: PASS }).expect(201);
      const token = (await http.post('/auth/login').send({ email, password: PASS }).expect(200)).body.data.accessToken as string;
      await http.post('/bureaus/me/documents').set(auth(token)).field('docType', 'NIB').attach('file', png(9), 'nib.png').expect(201);
      const bureauId = (await ds.query('SELECT b.id FROM bureaus b JOIN users u ON u.id=b.user_id WHERE u.email=$1', [email]))[0].id;
      await http.patch(`/admin/bureaus/${bureauId}/verification`).set(auth(adminToken)).send({ status: 'VERIFIED' }).expect(200);
      if (email === 'biro1@mail.com') biroToken = token; else biro2Token = token;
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

  // ============================================================ membuat pesanan
  describe('Membuat pesanan (BR-02, BR-05)', () => {
    it('berhasil: harga dihitung server, menunggu bayar, batas bayar sekitar 12 jam, kursi berkurang', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();

      const res = await book(w.token, trip.id, 2, {
        pickupPointId: trip.pickupPointId, passengers: [{ fullName: 'Rani' }, { fullName: 'Budi', phone: '081234567891' }],
      }).expect(201);

      const b = res.body.data.booking;
      expect(b.status).toBe('PENDING_PAYMENT');
      expect(b.totalAmount).toBe(1_700_000);
      expect(b.bookingCode).toBeNull(); // kode baru tampil setelah lunas
      expect(b.passengers).toHaveLength(2);
      expect(b.canPay).toBe(true);
      expect(b.secondsLeft).toBeGreaterThan(11 * 3600 + 59 * 60);
      expect(b.secondsLeft).toBeLessThanOrEqual(12 * 3600);
      expect(await reserved(trip.id)).toBe(2);

      const detail = (await http.get(`/trips/${trip.id}`).set(auth(w.token)).expect(200)).body.data;
      expect(detail.seatsLeft).toBe(8);
    });

    it('harga dari klien diabaikan (kolom tidak dikenal ditolak 400)', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();

      await book(w.token, trip.id, 1, { totalAmount: 1 }).expect(400);
    });

    it('1 peserta tanpa data peserta -> diisi dari profil', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();

      const res = await book(w.token, trip.id, 1).expect(201);

      expect(res.body.data.booking.passengers[0].fullName).toMatch(/^Wisatawan \d+$/);
    });

    it('pesanan menunggu bayar kedua pada trip yang sama ditolak 409 BOOKING_PENDING_EXISTS', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();
      await book(w.token, trip.id).expect(201);

      const res = await book(w.token, trip.id).expect(409);

      expect(res.body.errorCode).toBe('BOOKING_PENDING_EXISTS');
    });

    it('trip DRAFT/tersembunyi/tidak ada -> 404 atau 409; peran Biro tidak boleh memesan -> 403', async () => {
      const draft = (await http.post('/bureaus/me/trips').set(auth(biroToken)).field('data', JSON.stringify(tripBody())).expect(201)).body.data.trip.id;
      const w = await newWisatawan();

      expect((await book(w.token, draft).expect(409)).body.errorCode).toBe('TRIP_NOT_BOOKABLE');
      await book(w.token, '11111111-1111-4111-8111-111111111111').expect(404);
      await book(biroToken, draft).expect(403);

      const live = await publishedTrip();
      await http.patch(`/admin/trips/${live.id}/hide`).set(auth(adminToken)).send({ reason: 'uji' }).expect(200);
      await book(w.token, live.id).expect(404);
    });

    it('pendaftaran sudah ditutup (close date lewat / trip CLOSED) -> 409 REGISTRATION_CLOSED', async () => {
      const trip = await publishedTrip();
      await http.patch(`/bureaus/me/trips/${trip.id}/close`).set(auth(biroToken)).expect(200);
      const w = await newWisatawan();

      expect((await book(w.token, trip.id).expect(409)).body.errorCode).toBe('REGISTRATION_CLOSED');
    });
  });

  // ============================================================ perebutan kursi
  describe('Perebutan kursi: yang tercepat dapat (TC-08, TC-09)', () => {
    it('sisa 1 kursi, 5 orang memesan BERSAMAAN: tepat 1 berhasil, 4 "trip penuh"', async () => {
      const trip = await publishedTrip({ capacity: 5 });
      const holder = await newWisatawan();
      await book(holder.token, trip.id, 4, { passengers: [1, 2, 3, 4].map((n) => ({ fullName: `P${n}` })) }).expect(201);
      // (4 kursi sudah ditahan; sisa 1)
      const racers = await Promise.all([1, 2, 3, 4, 5].map(() => newWisatawan()));

      const results = await Promise.all(racers.map((r) => book(r.token, trip.id, 1)));

      const ok = results.filter((r) => r.status === 201);
      const full = results.filter((r) => r.status === 409);
      expect(ok).toHaveLength(1);
      expect(full).toHaveLength(4);
      for (const r of full) {
        expect(r.body.errorCode).toBe('SEAT_NOT_ENOUGH');
        expect(r.body.message).toContain('penuh');
      }
      expect(await reserved(trip.id)).toBe(5); // tidak pernah melebihi kapasitas
    }, 60_000);

    it('10 orang berebut 3 kursi: tepat 3 berhasil', async () => {
      const trip = await publishedTrip({ capacity: 3 });
      const racers = await Promise.all(Array.from({ length: 10 }, () => newWisatawan()));

      const results = await Promise.all(racers.map((r) => book(r.token, trip.id, 1)));

      expect(results.filter((r) => r.status === 201)).toHaveLength(3);
      expect(results.filter((r) => r.status === 409 && r.body.errorCode === 'SEAT_NOT_ENOUGH')).toHaveLength(7);
      expect(await reserved(trip.id)).toBe(3);
    }, 90_000);

    it('sisa 1 kursi tetapi memesan 2 -> 409 dengan pesan sisa kursi', async () => {
      const trip = await publishedTrip({ capacity: 3 });
      const a = await newWisatawan();
      await book(a.token, trip.id, 2).send({ passengers: [{ fullName: 'A' }, { fullName: 'B' }] }).expect(201);
      const b = await newWisatawan();

      const res = await book(b.token, trip.id, 2, { passengers: [{ fullName: 'C' }, { fullName: 'D' }] }).expect(409);

      expect(res.body.message).toContain('Tersisa 1');
    });

    it('pesanan yang melewati batas bayar melepas kursinya SEGERA, sebelum penjadwal berjalan (BR-02)', async () => {
      const trip = await publishedTrip({ capacity: 1 });
      const a = await newWisatawan();
      const first = (await book(a.token, trip.id).expect(201)).body.data.booking;
      const b = await newWisatawan();
      expect((await book(b.token, trip.id).expect(409)).body.errorCode).toBe('SEAT_NOT_ENOUGH'); // kursi masih ditahan A

      await ds.query(`UPDATE bookings SET expires_at = NOW() - interval '1 minute' WHERE id = $1`, [first.id]);

      await book(b.token, trip.id).expect(201); // kursi sudah kembali, padahal penjadwal belum jalan
    });
  });

  // ============================================================ hangus otomatis
  describe('Hangus otomatis', () => {
    it('penjadwal mengubah pesanan lewat batas menjadi EXPIRED + log + notifikasi; bayar sesudahnya ditolak (TC-10)', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();
      const created = (await book(w.token, trip.id).expect(201)).body.data.booking;
      await ds.query(`UPDATE bookings SET expires_at = NOW() - interval '1 minute' WHERE id = $1`, [created.id]);

      const count = await expiry.expireDueBookings();

      expect(count).toBeGreaterThanOrEqual(1);
      const detail = (await http.get(`/bookings/${created.id}`).set(auth(w.token)).expect(200)).body.data;
      expect(detail.status).toBe('EXPIRED');
      expect(detail.canPay).toBe(false);
      expect((await http.post(`/bookings/${created.id}/payment`).set(auth(w.token)).expect(409)).body.errorCode).toBe('BOOKING_EXPIRED');

      const notif = (await http.get('/notifications').set(auth(w.token)).expect(200)).body.data.items;
      expect(notif.map((n: { type: string }) => n.type)).toContain('BOOKING_EXPIRED');
      const logs = await ds.query(`SELECT to_status, actor_id FROM booking_logs WHERE booking_id=$1 ORDER BY created_at`, [created.id]);
      expect(logs.map((l: { to_status: string }) => l.to_status)).toEqual(['PENDING_PAYMENT', 'EXPIRED']);
      expect(logs[1].actor_id).toBeNull(); // tindakan sistem
    });

    it('menjalankan penjadwal dua kali tidak menghanguskan ulang / membuat notifikasi ganda', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();
      const created = (await book(w.token, trip.id).expect(201)).body.data.booking;
      await ds.query(`UPDATE bookings SET expires_at = NOW() - interval '1 minute' WHERE id = $1`, [created.id]);

      await Promise.all([expiry.expireDueBookings(), expiry.expireDueBookings()]);

      const n = await ds.query(`SELECT COUNT(*)::int c FROM notifications WHERE user_id=$1 AND type='BOOKING_EXPIRED'`, [w.id]);
      expect(n[0].c).toBe(1);
    });
  });

  // ============================================================ pembayaran
  describe('Pembayaran Midtrans (mode mock)', () => {
    it('membuat tagihan: token ada, memanggil lagi memakai tagihan yang sama (tidak ganda)', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id, 2, { passengers: [{ fullName: 'A' }, { fullName: 'B' }] }).expect(201)).body.data.booking;

      const first = (await http.post(`/bookings/${b.id}/payment`).set(auth(w.token)).expect(201)).body.data;
      const again = (await http.post(`/bookings/${b.id}/payment`).set(auth(w.token)).expect(201)).body.data;

      expect(first.snapToken).toMatch(/^mock-/);
      expect(first.amount).toBe(1_700_000);
      expect(again.snapToken).toBe(first.snapToken);
      expect(again.orderId).toBe(first.orderId);
      expect(Number((await ds.query(`SELECT COUNT(*) c FROM payments WHERE booking_id=$1`, [b.id]))[0].c)).toBe(1);
    });

    it('tanda tangan SALAH ditolak 403 dan pesanan tetap menunggu (TC-12)', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id).expect(201)).body.data.booking;
      const { orderId, amount } = (await http.post(`/bookings/${b.id}/payment`).set(auth(w.token)).expect(201)).body.data;
      const gross = `${Number(amount).toFixed(2)}`;

      const res = await http.post('/payments/midtrans/notification')
        .send({ order_id: orderId, status_code: '200', gross_amount: gross, transaction_status: 'settlement', signature_key: sign(orderId, '200', gross, 'kunci-penyerang') })
        .expect(403);

      expect(res.body.errorCode).toBe('INVALID_SIGNATURE');
      expect((await http.get(`/bookings/${b.id}`).set(auth(w.token))).body.data.status).toBe('PENDING_PAYMENT');
    });

    it('lunas lewat webhook: PAID, kode booking tampil, notifikasi Wisatawan dan Biro (TC-10)', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id, 2, { passengers: [{ fullName: 'A' }, { fullName: 'B' }] }).expect(201)).body.data.booking;

      await pay(w.token, b.id);

      const detail = (await http.get(`/bookings/${b.id}`).set(auth(w.token)).expect(200)).body.data;
      expect(detail.status).toBe('PAID');
      expect(detail.bookingCode).toMatch(/^TRZ-\d{8}-[A-Z2-9]{6}$/);
      expect(detail.payment.status).toBe('PAID');
      const poll = (await http.get(`/bookings/${b.id}/payment-status`).set(auth(w.token)).expect(200)).body.data;
      expect(poll).toMatchObject({ bookingStatus: 'PAID', paymentStatus: 'PAID' });

      const mine = (await http.get('/notifications').set(auth(w.token))).body.data.items.map((n: { type: string }) => n.type);
      expect(mine).toContain('PAYMENT_PAID');
      const biro = (await http.get('/notifications').set(auth(biroToken))).body.data.items.map((n: { type: string }) => n.type);
      expect(biro).toContain('BOOKING_NEW');
    });

    it('webhook yang sama dikirim 3 kali: hanya 1 perubahan, tanpa notifikasi ganda (TC-13)', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id).expect(201)).body.data.booking;
      const { orderId, gross } = await pay(w.token, b.id);

      for (let i = 0; i < 2; i++) {
        await http.post('/payments/midtrans/notification')
          .send({ order_id: orderId, status_code: '200', gross_amount: gross, transaction_status: 'settlement', signature_key: sign(orderId, '200', gross) })
          .expect(200);
      }

      const paidLogs = await ds.query(`SELECT COUNT(*)::int c FROM booking_logs WHERE booking_id=$1 AND to_status='PAID'`, [b.id]);
      expect(paidLogs[0].c).toBe(1);
      const n = await ds.query(`SELECT COUNT(*)::int c FROM notifications WHERE user_id=$1 AND type='PAYMENT_PAID'`, [w.id]);
      expect(n[0].c).toBe(1);
    });

    it('webhook serentak (5x) untuk pembayaran yang sama tetap hanya 1 perubahan', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id).expect(201)).body.data.booking;
      const { orderId, amount } = (await http.post(`/bookings/${b.id}/payment`).set(auth(w.token)).expect(201)).body.data;
      const gross = `${Number(amount).toFixed(2)}`;
      const hit = () => http.post('/payments/midtrans/notification')
        .send({ order_id: orderId, status_code: '200', gross_amount: gross, transaction_status: 'settlement', signature_key: sign(orderId, '200', gross) });

      const all = await Promise.all([hit(), hit(), hit(), hit(), hit()]);

      expect(all.every((r) => r.status === 200)).toBe(true);
      const n = await ds.query(`SELECT COUNT(*)::int c FROM notifications WHERE user_id=$1 AND type='PAYMENT_PAID'`, [w.id]);
      expect(n[0].c).toBe(1);
    });

    it('jumlah dibayar tidak sama dengan tagihan -> tidak dianggap lunas', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id).expect(201)).body.data.booking;
      const { orderId } = (await http.post(`/bookings/${b.id}/payment`).set(auth(w.token)).expect(201)).body.data;

      await http.post('/payments/midtrans/notification')
        .send({ order_id: orderId, status_code: '200', gross_amount: '1000.00', transaction_status: 'settlement', signature_key: sign(orderId, '200', '1000.00') })
        .expect(200);

      expect((await http.get(`/bookings/${b.id}`).set(auth(w.token))).body.data.status).toBe('PENDING_PAYMENT');
    });

    it('uang masuk SETELAH pesanan hangus: pesanan tidak hidup lagi, tercatat refund 100% untuk Admin', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id).expect(201)).body.data.booking;
      const { orderId, amount } = (await http.post(`/bookings/${b.id}/payment`).set(auth(w.token)).expect(201)).body.data;
      await ds.query(`UPDATE bookings SET expires_at = NOW() - interval '1 minute' WHERE id = $1`, [b.id]);
      await expiry.expireDueBookings();
      const gross = `${Number(amount).toFixed(2)}`;

      await http.post('/payments/midtrans/notification')
        .send({ order_id: orderId, status_code: '200', gross_amount: gross, transaction_status: 'settlement', signature_key: sign(orderId, '200', gross) })
        .expect(200);

      const row = (await ds.query(`SELECT status, refund_status, refund_amount FROM bookings WHERE id=$1`, [b.id]))[0];
      expect(row.status).toBe('EXPIRED');
      expect(row.refund_status).toBe('PENDING');
      expect(Number(row.refund_amount)).toBe(Number(amount));
    });

    it('pesanan orang lain: lihat / bayar / cek status -> 404', async () => {
      const trip = await publishedTrip();
      const a = await newWisatawan();
      const other = await newWisatawan();
      const b = (await book(a.token, trip.id).expect(201)).body.data.booking;

      await http.get(`/bookings/${b.id}`).set(auth(other.token)).expect(404);
      await http.post(`/bookings/${b.id}/payment`).set(auth(other.token)).expect(404);
      await http.get(`/bookings/${b.id}/payment-status`).set(auth(other.token)).expect(404);
      await http.patch(`/bookings/${b.id}/cancel`).set(auth(other.token)).send({}).expect(404);
    });
  });

  // ============================================================ pembatalan
  describe('Pembatalan oleh Wisatawan (BR-04, TC-11)', () => {
    // Trip berangkat N hari lagi (masa pendaftaran dibuat pendek agar sah)
    const tripIn = (days: number) =>
      publishedTrip({ departureDate: addDays(today, days), returnDate: addDays(today, days + 1), registrationCloseDate: addDays(today, 1) });

    it.each([[8, 200], [7, 200], [6, 409]])('trip berangkat H-%i -> HTTP %i', async (days, expected) => {
      const trip = await tripIn(days);
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id, 2, { passengers: [{ fullName: 'A' }, { fullName: 'B' }] }).expect(201)).body.data.booking;
      await pay(w.token, b.id);

      const preview = (await http.get(`/bookings/${b.id}/cancel-preview`).set(auth(w.token)).expect(200)).body.data;
      expect(preview.canCancel).toBe(expected === 200);

      const res = await http.patch(`/bookings/${b.id}/cancel`).set(auth(w.token)).send({ refundAccount: 'BCA 1234567890 a.n. Rani', reason: 'Berhalangan' });
      expect(res.status).toBe(expected);

      if (expected === 200) {
        expect(preview.refundAmount).toBe(850_000); // 50% dari 1.700.000
        expect(res.body.data.booking.status).toBe('CANCELLED');
        expect(res.body.data.booking.cancellation).toMatchObject({ refundAmount: 850_000, refundStatus: 'PENDING' });
        expect(await reserved(trip.id)).toBe(0); // kursi kembali tersedia
      } else {
        expect(res.body.errorCode).toBe('CANCELLATION_PAST_DEADLINE');
        expect(await reserved(trip.id)).toBe(2);
      }
    }, 60_000);

    it('lunas tanpa rekening refund -> 400; rekening tidak pernah muncul di tampilan Wisatawan', async () => {
      const trip = await tripIn(10);
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id).expect(201)).body.data.booking;
      await pay(w.token, b.id);

      const res = await http.patch(`/bookings/${b.id}/cancel`).set(auth(w.token)).send({}).expect(400);
      expect(res.body.errors.map((e: { field: string }) => e.field)).toContain('refundAccount');

      const ok = await http.patch(`/bookings/${b.id}/cancel`).set(auth(w.token)).send({ refundAccount: 'RAHASIA-REK-999' }).expect(200);
      expect(JSON.stringify(ok.body)).not.toContain('RAHASIA-REK-999');
    });

    it('belum bayar: batal bebas tanpa refund, kursi kembali', async () => {
      const trip = await tripIn(3);
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id).expect(201)).body.data.booking;
      await http.post(`/bookings/${b.id}/payment`).set(auth(w.token)).expect(201);

      const res = await http.patch(`/bookings/${b.id}/cancel`).set(auth(w.token)).send({}).expect(200);

      expect(res.body.data.booking.cancellation.refundStatus).toBe('NONE');
      expect(await reserved(trip.id)).toBe(0);
      await http.patch(`/bookings/${b.id}/cancel`).set(auth(w.token)).send({}).expect(409); // sudah batal
    });
  });

  // ============================================================ Biro: peserta & check-in
  describe('Biro: daftar peserta dan check-in (TC-14)', () => {
    it('hanya peserta pesanan LUNAS tampil; check-in oleh pemilik; Biro lain 403; batal setelah check-in 409', async () => {
      const trip = await publishedTrip();
      const lunas = await newWisatawan();
      const menunggu = await newWisatawan();
      const bPaid = (await book(lunas.token, trip.id, 2, { passengers: [{ fullName: 'Rani' }, { fullName: 'Budi' }] }).expect(201)).body.data.booking;
      await book(menunggu.token, trip.id, 1).expect(201);
      await pay(lunas.token, bPaid.id);

      const list = (await http.get(`/bureaus/me/trips/${trip.id}/passengers`).set(auth(biroToken)).expect(200)).body.data;
      expect(list.items).toHaveLength(2);
      expect(list.summary).toEqual({ totalPassengers: 2, checkedIn: 0, notYetCheckedIn: 2 });
      const code = list.items[0].bookingCode;
      const found = (await http.get(`/bureaus/me/trips/${trip.id}/passengers`).set(auth(biroToken)).query({ search: code }).expect(200)).body.data;
      expect(found.items).toHaveLength(2);

      const passengerId = list.items[0].passengerId;
      await http.patch(`/bureaus/me/trips/${trip.id}/passengers/${passengerId}/check-in`).set(auth(biro2Token)).send({ checkedIn: true }).expect(403);
      await http.get(`/bureaus/me/trips/${trip.id}/passengers`).set(auth(biro2Token)).expect(403);
      await http.patch(`/bureaus/me/trips/${trip.id}/passengers/${passengerId}/check-in`).set(auth(lunas.token)).send({ checkedIn: true }).expect(403);

      const done = await http.patch(`/bureaus/me/trips/${trip.id}/passengers/${passengerId}/check-in`).set(auth(biroToken)).send({ checkedIn: true }).expect(200);
      expect(done.body.data.passenger.isCheckedIn).toBe(true);
      const after = (await http.get(`/bureaus/me/trips/${trip.id}/passengers`).set(auth(biroToken))).body.data;
      expect(after.summary.checkedIn).toBe(1);

      const cancel = await http.patch(`/bookings/${bPaid.id}/cancel`).set(auth(lunas.token)).send({ refundAccount: 'BCA 1' }).expect(409);
      expect(cancel.body.errorCode).toBe('ALREADY_CHECKED_IN');

      await http.patch(`/bureaus/me/trips/${trip.id}/passengers/${passengerId}/check-in`).set(auth(biroToken)).send({ checkedIn: false }).expect(200);
    });

    it('check-in peserta dari pesanan yang belum lunas -> 404/409', async () => {
      const trip = await publishedTrip();
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id).expect(201)).body.data.booking;
      const passengerId = (await ds.query(`SELECT id FROM booking_passengers WHERE booking_id=$1`, [b.id]))[0].id;

      await http.patch(`/bureaus/me/trips/${trip.id}/passengers/${passengerId}/check-in`).set(auth(biroToken)).send({ checkedIn: true }).expect(409);
    });
  });

  // ============================================================ Admin: refund
  describe('Admin: refund (FR-D08)', () => {
    it('antrean refund -> tandai selesai -> notifikasi; ditandai dua kali 409', async () => {
      const trip = await publishedTrip({ departureDate: addDays(today, 12), returnDate: addDays(today, 13), registrationCloseDate: addDays(today, 1) });
      const w = await newWisatawan();
      const b = (await book(w.token, trip.id, 2, { passengers: [{ fullName: 'A' }, { fullName: 'B' }] }).expect(201)).body.data.booking;
      await pay(w.token, b.id);
      await http.patch(`/bookings/${b.id}/cancel`).set(auth(w.token)).send({ refundAccount: 'BCA 555 a.n. Rani' }).expect(200);

      const queue = (await http.get('/admin/bookings').set(auth(adminToken)).query({ refundStatus: 'PENDING', search: w.email }).expect(200)).body.data;
      expect(queue.items).toHaveLength(1);
      expect(queue.items[0].refundAmount).toBe(850_000);
      await http.get('/admin/bookings').set(auth(w.token)).expect(403);
      await http.get('/admin/bookings').set(auth(biroToken)).expect(403);

      const detail = (await http.get(`/admin/bookings/${b.id}`).set(auth(adminToken)).expect(200)).body.data;
      expect(detail.refund.account).toBe('BCA 555 a.n. Rani'); // Admin boleh melihat rekening
      expect(detail.history.map((h: { toStatus: string }) => h.toStatus)).toEqual(['PENDING_PAYMENT', 'PAID', 'CANCELLED']);

      await http.patch(`/admin/bookings/${b.id}/refund`).set(auth(adminToken)).send({ note: 'Transfer BCA ref 8812' }).expect(200);
      await http.patch(`/admin/bookings/${b.id}/refund`).set(auth(adminToken)).send({ note: 'lagi' }).expect(409);
      await http.patch(`/admin/bookings/${b.id}/refund`).set(auth(adminToken)).send({}).expect(400);

      const types = (await http.get('/notifications').set(auth(w.token))).body.data.items.map((n: { type: string }) => n.type);
      expect(types).toContain('REFUND_UPDATE');
      const logs = (await http.get('/admin/booking-logs').set(auth(adminToken)).query({ bookingId: b.id }).expect(200)).body.data;
      expect(logs.items.length).toBeGreaterThanOrEqual(4);
      await http.get('/admin/booking-logs').set(auth(w.token)).expect(403);
    });

    it('ringkasan dashboard Admin memuat angka pesanan dan refund menunggu', async () => {
      const res = (await http.get('/dashboard/admin/summary').set(auth(adminToken)).expect(200)).body.data;

      expect(res.bookings.PAID).toBeGreaterThan(0);
      expect(res.revenue.paidBookingsAmount).toBeGreaterThan(0);
      expect(res).toHaveProperty('refunds.pendingCount');
      await http.get('/dashboard/admin/summary').set(auth(biroToken)).expect(403);
    });
  });

  // ============================================================ Biro membatalkan trip
  describe('Biro membatalkan trip (BR-06)', () => {
    it('semua pesanan ikut dibatalkan: lunas = refund 100%, belum bayar = batal; trip tidak bisa dipesan lagi', async () => {
      const trip = await publishedTrip();
      const a = await newWisatawan();
      const b = await newWisatawan();
      const paid = (await book(a.token, trip.id, 2, { passengers: [{ fullName: 'A' }, { fullName: 'B' }] }).expect(201)).body.data.booking;
      const waiting = (await book(b.token, trip.id, 1).expect(201)).body.data.booking;
      await pay(a.token, paid.id);

      const res = await http.patch(`/bureaus/me/trips/${trip.id}/cancel`).set(auth(biroToken)).expect(200);

      expect(res.body.message).toContain('2 pesanan');
      const p = (await http.get(`/bookings/${paid.id}`).set(auth(a.token))).body.data;
      expect(p.status).toBe('CANCELLED');
      expect(p.cancellation).toMatchObject({ refundAmount: 1_700_000, refundStatus: 'PENDING' }); // 100%
      const w = (await http.get(`/bookings/${waiting.id}`).set(auth(b.token))).body.data;
      expect(w.status).toBe('CANCELLED');
      expect(w.cancellation.refundStatus).toBe('NONE');
      expect(await reserved(trip.id)).toBe(0);

      const types = (await http.get('/notifications').set(auth(a.token))).body.data.items.map((n: { type: string }) => n.type);
      expect(types).toContain('BOOKING_CANCELLED');

      const c = await newWisatawan();
      await book(c.token, trip.id).expect(409);
    });
  });

  // ============================================================ Pesanan Saya
  describe('Pesanan Saya (FR-W08)', () => {
    it('tab WAITING / ACTIVE / CANCELLED dan paginasi', async () => {
      const w = await newWisatawan();
      const t1 = await publishedTrip();
      const t2 = await publishedTrip();
      const t3 = await publishedTrip();
      const waiting = (await book(w.token, t1.id).expect(201)).body.data.booking;
      const paid = (await book(w.token, t2.id).expect(201)).body.data.booking;
      await pay(w.token, paid.id);
      const cancelled = (await book(w.token, t3.id).expect(201)).body.data.booking;
      await http.patch(`/bookings/${cancelled.id}/cancel`).set(auth(w.token)).send({}).expect(200);

      const tab = async (name: string) =>
        (await http.get('/bookings').set(auth(w.token)).query({ tab: name }).expect(200)).body.data.items.map((i: { id: string }) => i.id);
      expect(await tab('WAITING')).toEqual([waiting.id]);
      expect(await tab('ACTIVE')).toEqual([paid.id]);
      expect(await tab('CANCELLED')).toEqual([cancelled.id]);
      expect(await tab('DONE')).toEqual([]);

      const all = (await http.get('/bookings').set(auth(w.token)).query({ page: 1, limit: 2 }).expect(200)).body.data;
      expect(all.items).toHaveLength(2);
      expect(all.meta.totalItems).toBe(3);
      await http.get('/bookings').set(auth(w.token)).query({ tab: 'XYZ' }).expect(400);
    });
  });
});
