// E2E: pemesanan grup, booking otomatis saat ACC, rundown penawaran, balasan ulasan, dashboard,
// pemantau email/push, dan RBAC database + CASL + audit log. Jalan hanya jika E2E_DB_HOST diisi.
import { existsSync, readdirSync, rmSync } from 'fs';
import { join } from 'path';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import request from 'supertest';

const enabled = !!process.env.E2E_DB_HOST;
const STORAGE = '/tmp/tripzy-e2e-features2';
const ADMIN_EMAIL = 'admin@tripzy.com';
const ADMIN_PASS = 'Admin#2026x';
const PASS = 'Tripzy#2026';

const png = (n = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, n)]);
const addDays = (base: string, days: number) => new Date(new Date(`${base}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);

describe.skipIf(!enabled)('Fitur lanjutan 2 (E2E, PostgreSQL asli)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let http: ReturnType<typeof request>;
  let today: string;
  let adminToken: string, biroToken: string, biro2Token: string;
  let ids: { dest: string; bus32: string; bus50: string; cat1: string };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let svc: Record<string, any>;
  let seq = 0;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const one = async (sql: string, params: unknown[] = []) => (await ds.query(sql, params))[0];

  const tripBody = (over: Record<string, unknown> = {}) => ({
    destinationId: ids.dest, vehicleTypeId: ids.bus32, categoryIds: [ids.cat1], title: 'Bromo Grup', description: 'Sunrise',
    price: 500000, capacity: 30, departureDate: addDays(today, 20), returnDate: addDays(today, 21), departureTime: '19:30',
    registrationOpenDate: today, registrationCloseDate: addDays(today, 15), accommodationName: 'Homestay',
    pickupPoints: [{ type: 'PICKUP', name: 'Terminal', pickupTime: '19:30', mapUrl: 'https://maps.google.com/?q=1,2' }],
    benefits: ['Tiket masuk'], ...over,
  });
  async function publishedTrip(over: Record<string, unknown> = {}) {
    const created = await http.post('/bureaus/me/trips').set(auth(biroToken)).field('data', JSON.stringify(tripBody(over)))
      .attach('gallery', png(1), 'g.png').attach('rundown', png(2), 'r.png').expect(201);
    const id = created.body.data.trip.id as string;
    await http.patch(`/bureaus/me/trips/${id}/publish`).set(auth(biroToken)).expect(200);
    return id;
  }
  async function newWisatawan() {
    const email = `f2w${++seq}@mail.com`;
    const reg = await http.post('/auth/register').send({ name: `Dua Orang${seq}`, email, phone: '081234567890', password: PASS, confirmPassword: PASS }).expect(201);
    const login = await http.post('/auth/login').send({ email, password: PASS }).expect(200);
    return { token: login.body.data.accessToken as string, id: reg.body.data.user.id as string, email };
  }
  async function pay(token: string, bookingId: string) {
    const created = await http.post(`/bookings/${bookingId}/payment`).set(auth(token)).expect(201);
    const { orderId, amount } = created.body.data;
    const gross = Number(amount).toFixed(2);
    const { createHash } = await import('crypto');
    const signature = createHash('sha512').update(orderId + '200' + gross + 'SB-Mid-server-e2e').digest('hex');
    await http.post('/payments/midtrans/notification')
      .send({ order_id: orderId, status_code: '200', gross_amount: gross, transaction_status: 'settlement', payment_type: 'bank_transfer', signature_key: signature }).expect(200);
  }
  async function newAdmin(name: string) {
    const email = `f2a${++seq}@mail.com`;
    const created = await http.post('/users').set(auth(adminToken)).send({ name, email, phone: '081234567891', password: PASS, role: 'ADMIN' }).expect(201);
    const login = await http.post('/auth/login').send({ email, password: PASS }).expect(200);
    return { token: login.body.data.accessToken as string, id: created.body.data.id as string };
  }

  beforeAll(async () => {
    Object.assign(process.env, {
      NODE_ENV: 'development', JWT_SECRET: 'x'.repeat(40), THROTTLE_ENABLED: 'false', SCHEDULER_ENABLED: 'false',
      MIDTRANS_MODE: 'mock', MIDTRANS_SERVER_KEY: 'SB-Mid-server-e2e',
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
    const { todayWib } = await import('../src/common/utils/wib-date.util.js');
    const { TripLifecycleService } = await import('../src/automation/trip-lifecycle.service.js');
    const { PermissionsService } = await import('../src/rbac/permissions.service.js');
    const { RbacSeederService } = await import('../src/rbac/rbac-seeder.service.js');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true }, exceptionFactory: validationExceptionFactory }));
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalInterceptors(new TransformResponseInterceptor());
    await app.init();

    http = request(app.getHttpServer());
    ds = app.get(DataSource);
    today = todayWib();
    svc = { lifecycle: app.get(TripLifecycleService), permissions: app.get(PermissionsService), seeder: app.get(RbacSeederService) };

    adminToken = (await http.post('/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASS }).expect(200)).body.data.accessToken;
    for (const [name, email] of [['PT Dua Tour', 'f2biro1@mail.com'], ['CV Dua Lagi', 'f2biro2@mail.com']]) {
      await http.post('/auth/register-bureau').send({ name, email, phone: '0315551234', password: PASS, confirmPassword: PASS }).expect(201);
      const token = (await http.post('/auth/login').send({ email, password: PASS }).expect(200)).body.data.accessToken as string;
      await http.post('/bureaus/me/documents').set(auth(token)).field('docType', 'NIB').attach('file', png(9), 'nib.png').expect(201);
      const bureauId = (await ds.query('SELECT b.id FROM bureaus b JOIN users u ON u.id=b.user_id WHERE u.email=$1', [email]))[0].id;
      await http.patch(`/admin/bureaus/${bureauId}/verification`).set(auth(adminToken)).send({ status: 'VERIFIED' }).expect(200);
      if (email === 'f2biro1@mail.com') biroToken = token; else biro2Token = token;
    }
    const q = async (sql: string) => (await ds.query(sql))[0].id as string;
    ids = {
      dest: await q(`SELECT id FROM destinations WHERE name='Gunung Bromo'`),
      bus32: await q(`SELECT id FROM vehicle_types WHERE name='Bus Besar + Legrest'`),
      bus50: await q(`SELECT id FROM vehicle_types WHERE name='Bus Besar Reguler'`),
      cat1: await q(`SELECT id FROM categories ORDER BY name LIMIT 1`),
    };
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    rmSync(STORAGE, { recursive: true, force: true });
  });

  // ============================================================ Pemesanan grup
  describe('Pemesanan grup (> 10 peserta)', () => {
    it('grup 20 orang tanpa data peserta: pemesan jadi peserta pertama, sisanya "Peserta N", lalu dilengkapi lewat PATCH', async () => {
      const tripId = await publishedTrip({ vehicleTypeId: ids.bus50, capacity: 45 });
      const w = await newWisatawan(); const other = await newWisatawan();

      const created = await http.post('/bookings').set(auth(w.token)).send({ tripId, participantCount: 20 }).expect(201);
      const bookingId = created.body.data.booking.id as string;
      const rows = await ds.query('SELECT id, full_name FROM booking_passengers WHERE booking_id=$1 ORDER BY created_at, id', [bookingId]);
      expect(rows).toHaveLength(20);
      expect(rows.filter((r: { full_name: string }) => r.full_name.startsWith('Dua Orang'))).toHaveLength(1);
      expect(rows.filter((r: { full_name: string }) => /^Peserta \d+$/.test(r.full_name))).toHaveLength(19);

      const target = rows.find((r: { full_name: string }) => r.full_name.startsWith('Peserta'));
      const patched = await http.patch(`/bookings/${bookingId}/passengers/${target.id}`).set(auth(w.token)).send({ fullName: 'Budi Santoso', phone: '081299998888' }).expect(200);
      expect(patched.body.data).toMatchObject({ fullName: 'Budi Santoso', phone: '081299998888' });
      expect((await one('SELECT full_name FROM booking_passengers WHERE id=$1', [target.id])).full_name).toBe('Budi Santoso');

      await http.patch(`/bookings/${bookingId}/passengers/${target.id}`).set(auth(w.token)).send({}).expect(400);
      await http.patch(`/bookings/${bookingId}/passengers/${target.id}`).set(auth(other.token)).send({ fullName: 'Pembajak' }).expect(404);
      await http.patch(`/bookings/${bookingId}/passengers/${target.id}`).set(auth(w.token)).send({ fullName: '' }).expect(400);

      await pay(w.token, bookingId); // tetap bisa dilengkapi setelah dibayar
      await http.patch(`/bookings/${bookingId}/passengers/${target.id}`).set(auth(w.token)).send({ fullName: 'Budi S.' }).expect(200);
    });

    it('batas jumlah dan aturan lama: > 50 ditolak; <= 10 tetap wajib lengkap', async () => {
      const tripId = await publishedTrip({ title: 'Grup Batas' });
      const w = await newWisatawan();
      await http.post('/bookings').set(auth(w.token)).send({ tripId, participantCount: 51 }).expect(400);
      await http.post('/bookings').set(auth(w.token)).send({ tripId, participantCount: 4 }).expect(400); // tanpa data peserta
      await http.post('/bookings').set(auth(w.token)).send({ tripId, participantCount: 4, passengers: [{ fullName: 'A' }] }).expect(400);
      const full = await http.post('/bookings').set(auth(w.token)).send({ tripId, participantCount: 30 }).expect(201); // kapasitas 30
      expect(full.body.data.booking.participantCount).toBe(30);
    });
  });

  // ============================================================ ACC -> booking otomatis + rundown
  describe('Request Trip: booking otomatis dan rundown', () => {
    const reqBody = (over: Record<string, unknown> = {}) => ({ destinationId: ids.dest, peopleCount: 12, durationDays: 2, startDate: addDays(today, 12), ...over });
    const offerBody = (over: Record<string, unknown> = {}) => ({
      vehicleTypeId: ids.bus32, pricePerPerson: 600000, facilities: ['Transport'], description: 'Paket grup lengkap 2 hari',
      contactName: 'Pak Budi', contactPhone: '081234567899', ...over,
    });
    const rundownFiles = () => (existsSync(join(STORAGE, 'private', 'offers')) ? readdirSync(join(STORAGE, 'private', 'offers')) : []);

    it('rundown: unggah, buka (pemilik request / Biro / Admin), tolak pihak lain & file bukan gambar, ganti, hapus', async () => {
      const w = await newWisatawan(); const other = await newWisatawan();
      const reqId = (await http.post('/trip-requests').set(auth(w.token)).send(reqBody()).expect(201)).body.data.id as string;
      const offer = (await http.post(`/bureaus/me/trip-requests/${reqId}/offers`).set(auth(biroToken)).send(offerBody()).expect(201)).body.data;
      expect(offer.rundownUrl).toBeNull();

      await http.get(`/offers/${offer.id}/rundown`).set(auth(w.token)).expect(404); // belum ada
      await http.post(`/bureaus/me/offers/${offer.id}/rundown`).set(auth(biroToken)).attach('file', Buffer.from('bukan gambar'), 'a.png').expect(400);
      await http.post(`/bureaus/me/offers/${offer.id}/rundown`).set(auth(biroToken)).expect(400);
      await http.post(`/bureaus/me/offers/${offer.id}/rundown`).set(auth(biro2Token)).attach('file', png(3), 'r.png').expect(404); // penawaran Biro lain

      const up = await http.post(`/bureaus/me/offers/${offer.id}/rundown`).set(auth(biroToken)).attach('file', png(3), 'r.png').expect(201);
      expect(up.body.data.rundownUrl).toBe(`/offers/${offer.id}/rundown`);
      expect(rundownFiles()).toHaveLength(1);

      const file = await http.get(`/offers/${offer.id}/rundown`).set(auth(w.token)).expect(200);
      expect(file.headers['content-type']).toContain('image/png');
      await http.get(`/offers/${offer.id}/rundown`).set(auth(biroToken)).expect(200);
      await http.get(`/offers/${offer.id}/rundown`).set(auth(adminToken)).expect(200);
      await http.get(`/offers/${offer.id}/rundown`).set(auth(other.token)).expect(404);
      await http.get(`/offers/${offer.id}/rundown`).set(auth(biro2Token)).expect(404);

      const listed = (await http.get(`/trip-requests/${reqId}/offers`).set(auth(w.token)).expect(200)).body.data.items[0];
      expect(listed.rundownUrl).toBe(`/offers/${offer.id}/rundown`);

      // ganti: file lama ikut terhapus dari disk
      await http.post(`/bureaus/me/offers/${offer.id}/rundown`).set(auth(biroToken)).attach('file', png(4), 'r2.png').expect(201);
      expect(rundownFiles()).toHaveLength(1);

      await http.delete(`/bureaus/me/offers/${offer.id}/rundown`).set(auth(biroToken)).expect(200);
      expect(rundownFiles()).toHaveLength(0);
      await http.get(`/offers/${offer.id}/rundown`).set(auth(w.token)).expect(404);
    });

    it('ACC rombongan 12 orang: Trip Custom + pesanan otomatis (12 peserta) dalam satu transaksi, lalu bisa dibayar', async () => {
      const w = await newWisatawan();
      await http.post('/trip-requests').set(auth(w.token)).send(reqBody({ peopleCount: 51 })).expect(400); // maksimal 50

      const reqId = (await http.post('/trip-requests').set(auth(w.token)).send(reqBody()).expect(201)).body.data.id as string;
      const offerId = (await http.post(`/bureaus/me/trip-requests/${reqId}/offers`).set(auth(biroToken)).send(offerBody()).expect(201)).body.data.id as string;
      await http.post(`/bureaus/me/offers/${offerId}/rundown`).set(auth(biroToken)).attach('file', png(5), 'r.png').expect(201);

      const acc = (await http.post(`/trip-requests/${reqId}/offers/${offerId}/accept`).set(auth(w.token)).expect(200)).body.data;
      expect(acc.booking).toMatchObject({ participantCount: 12, totalAmount: 600000 * 12 });
      expect(acc.booking.bookingCode).toBeTruthy();

      const booking = await one(`SELECT status, trip_id, participant_count, notes FROM bookings WHERE id=$1`, [acc.booking.id]);
      expect(booking).toMatchObject({ status: 'PENDING_PAYMENT', trip_id: acc.tripId, participant_count: 12 });
      expect((await one('SELECT COUNT(*)::int c FROM booking_passengers WHERE booking_id=$1', [acc.booking.id])).c).toBe(12);

      // rundown tetap bisa dibuka setelah ACC, tetapi tidak bisa diubah lagi
      await http.get(`/offers/${offerId}/rundown`).set(auth(w.token)).expect(200);
      await http.post(`/bureaus/me/offers/${offerId}/rundown`).set(auth(biroToken)).attach('file', png(6), 'r.png').expect(409);

      // pesanan muncul di daftar pesanan Wisatawan dan bisa dibayar
      await pay(w.token, acc.booking.id);
      expect((await one('SELECT status FROM bookings WHERE id=$1', [acc.booking.id])).status).toBe('PAID');
      const detail = (await http.get(`/trip-requests/${reqId}`).set(auth(w.token)).expect(200)).body.data;
      expect(detail.customTripId).toBe(acc.tripId);
    });

    it('jika pembuatan pesanan gagal, ACC ikut dibatalkan (tidak ada Trip Custom setengah jadi)', async () => {
      const w = await newWisatawan();
      const reqId = (await http.post('/trip-requests').set(auth(w.token)).send(reqBody()).expect(201)).body.data.id as string;
      const offerId = (await http.post(`/bureaus/me/trip-requests/${reqId}/offers`).set(auth(biroToken)).send(offerBody()).expect(201)).body.data.id as string;
      // Simulasi kegagalan: tabel peserta ditolak database (constraint) pada pembuatan pesanan
      await ds.query(`ALTER TABLE booking_passengers ADD CONSTRAINT tmp_block CHECK (full_name <> 'Peserta 5') NOT VALID`);
      try {
        await http.post(`/trip-requests/${reqId}/offers/${offerId}/accept`).set(auth(w.token)).expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
      } finally {
        await ds.query(`ALTER TABLE booking_passengers DROP CONSTRAINT tmp_block`);
      }
      expect((await one(`SELECT status FROM trip_requests WHERE id=$1`, [reqId])).status).toBe('OPEN');
      expect((await one(`SELECT status FROM trip_offers WHERE id=$1`, [offerId])).status).toBe('SUBMITTED');
      expect((await one('SELECT COUNT(*)::int c FROM trips WHERE owner_user_id=$1', [w.id])).c).toBe(0);
      // setelah masalah teratasi, ACC berhasil
      await http.post(`/trip-requests/${reqId}/offers/${offerId}/accept`).set(auth(w.token)).expect(200);
    });
  });

  // ============================================================ Balasan ulasan (CASL)
  describe('Balasan ulasan oleh Biro', () => {
    let tripId: string, w: Awaited<ReturnType<typeof newWisatawan>>, bookingId: string, ratingId: string;

    beforeAll(async () => {
      tripId = await publishedTrip({ title: 'Trip Ulasan' });
      w = await newWisatawan();
      bookingId = (await http.post('/bookings').set(auth(w.token)).send({ tripId, participantCount: 1 }).expect(201)).body.data.booking.id;
      await pay(w.token, bookingId);
      await svc.lifecycle.completeFinishedTrips(100, addDays(today, 40));
      await http.post(`/bookings/${bookingId}/rating`).set(auth(w.token)).send({ score: 4, comment: 'Bagus' }).expect(201);
      ratingId = (await one('SELECT id FROM ratings WHERE booking_id=$1', [bookingId])).id;
    });

    it('Biro pemilik trip membalas; terlihat publik; notifikasi hanya pada balasan pertama; bisa diubah dan dihapus', async () => {
      await http.patch(`/bureaus/me/ratings/${ratingId}/reply`).set(auth(biroToken)).send({ reply: 'Terima kasih sudah ikut!' }).expect(200);
      const pub = (await http.get(`/trips/${tripId}/ratings`).set(auth(w.token)).expect(200)).body.data.items[0];
      expect(pub.reply).toMatchObject({ text: 'Terima kasih sudah ikut!' });
      const notif = async () => (await one(`SELECT COUNT(*)::int c FROM notifications WHERE user_id=$1 AND type='RATING_REPLY'`, [w.id])).c;
      expect(await notif()).toBe(1);

      await http.patch(`/bureaus/me/ratings/${ratingId}/reply`).set(auth(biroToken)).send({ reply: 'Sampai jumpa lagi' }).expect(200); // ubah
      expect(await notif()).toBe(1); // tidak ada notifikasi baru
      expect((await one('SELECT reply FROM ratings WHERE id=$1', [ratingId])).reply).toBe('Sampai jumpa lagi');

      expect((await http.get('/bureaus/me/ratings').set(auth(biroToken)).expect(200)).body.data.items[0].reply.text).toBe('Sampai jumpa lagi');
      await http.delete(`/bureaus/me/ratings/${ratingId}/reply`).set(auth(biroToken)).expect(200);
      expect((await one('SELECT reply FROM ratings WHERE id=$1', [ratingId])).reply).toBeNull();
    });

    it('Biro lain 404 (aturan kepemilikan CASL), Wisatawan 403 (role), kata kasar/kosong 400, ulasan tersembunyi 409', async () => {
      await http.patch(`/bureaus/me/ratings/${ratingId}/reply`).set(auth(biro2Token)).send({ reply: 'nyelonong' }).expect(404);
      await http.patch(`/bureaus/me/ratings/${ratingId}/reply`).set(auth(w.token)).send({ reply: 'saya sendiri' }).expect(403);
      await http.patch(`/bureaus/me/ratings/${ratingId}/reply`).set(auth(biroToken)).send({ reply: 'dasar anjing' }).expect(400);
      await http.patch(`/bureaus/me/ratings/${ratingId}/reply`).set(auth(biroToken)).send({ reply: '   ' }).expect(400);
      await ds.query('UPDATE ratings SET is_hidden=true WHERE id=$1', [ratingId]);
      await http.patch(`/bureaus/me/ratings/${ratingId}/reply`).set(auth(biroToken)).send({ reply: 'boleh?' }).expect(409);
      await ds.query('UPDATE ratings SET is_hidden=false WHERE id=$1', [ratingId]);
    });
  });

  // ============================================================ Dashboard
  describe('Dashboard fitur baru', () => {
    it('Admin: ringkasan rating, refund otomatis, request trip, penawaran, pengiriman', async () => {
      const s = (await http.get('/dashboard/admin/summary').set(auth(adminToken)).expect(200)).body.data;
      expect(s.ratings).toMatchObject({ total: expect.any(Number), average: expect.any(Number), awaitingReply: expect.any(Number) });
      expect(Object.keys(s.refundAutomation).sort()).toEqual(['autoQueue', 'needsManual', 'refunded']);
      expect(Object.keys(s.tripRequests).sort()).toEqual(['AWARDED', 'CANCELLED', 'EXPIRED', 'OPEN']);
      expect(s.tripOffers.ACCEPTED).toBeGreaterThanOrEqual(1);
      expect(Object.keys(s.notificationDeliveries).sort()).toEqual(['FAILED', 'PENDING', 'SENT', 'SKIPPED']);
      expect(s.revenue).toBeDefined(); // ringkasan lama tetap ada
    });

    it('Biro dan Wisatawan: ringkasan berisi data nyata', async () => {
      const b = (await http.get('/dashboard/biro').set(auth(biroToken)).expect(200)).body.data.summary;
      expect(b.ratings.total).toBeGreaterThanOrEqual(1);
      expect(b.trips.COMPLETED).toBeGreaterThanOrEqual(1);
      expect(b.offers.ACCEPTED).toBeGreaterThanOrEqual(1);
      expect(Object.keys(b.bookings).sort()).toEqual(['CANCELLED', 'EXPIRED', 'PAID', 'PENDING_PAYMENT']);

      const w = await newWisatawan();
      const tripId = await publishedTrip({ title: 'Trip Dashboard' });
      const bookingId = (await http.post('/bookings').set(auth(w.token)).send({ tripId, participantCount: 1 }).expect(201)).body.data.booking.id;
      await pay(w.token, bookingId);
      await svc.lifecycle.completeFinishedTrips(100, addDays(today, 60));
      const sum = (await http.get('/dashboard/wisatawan').set(auth(w.token)).expect(200)).body.data.summary;
      expect(sum.awaitingYourRating).toBe(1); // trip selesai, belum dinilai
      expect(sum.bookings.done).toBe(1);
      await http.post(`/bookings/${bookingId}/rating`).set(auth(w.token)).send({ score: 5 }).expect(201);
      expect((await http.get('/dashboard/wisatawan').set(auth(w.token)).expect(200)).body.data.summary.awaitingYourRating).toBe(0);
    });
  });

  // ============================================================ Pemantau email/push
  describe('Pemantau pengiriman email/push (Admin)', () => {
    it('daftar, filter, ringkasan, kirim ulang satu / semua yang gagal', async () => {
      const w = await newWisatawan();
      // Lewat service (bukan SQL mentah) agar baris kotak keluar ikut dibuat oleh subscriber
      await app.get((await import('../src/notifications/notifications.service.js')).NotificationsService).create({ userId: w.id, type: 'PAYMENT_PAID' as never, title: 'Uji pemantau' });
      const rows = await ds.query(`SELECT d.id FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.user_id=$1 ORDER BY d.channel`, [w.id]);
      expect(rows).toHaveLength(2); // EMAIL + PUSH
      const [emailId, pushId] = rows.map((r: { id: string }) => r.id);
      await ds.query(`UPDATE notification_deliveries SET status='FAILED', attempts=5, last_error='SMTP down' WHERE id=$1`, [emailId]);
      await ds.query(`UPDATE notification_deliveries SET status='SENT' WHERE id=$1`, [pushId]);

      const failed = (await http.get('/admin/notification-deliveries?status=FAILED&channel=EMAIL').set(auth(adminToken)).expect(200)).body.data;
      const item = failed.items.find((i: { id: string }) => i.id === emailId);
      expect(item).toMatchObject({ status: 'FAILED', lastError: 'SMTP down', recipient: { email: w.email }, notification: { title: 'Uji pemantau' } });
      expect((await http.get('/admin/notification-deliveries/summary').set(auth(adminToken)).expect(200)).body.data.EMAIL.FAILED).toBeGreaterThanOrEqual(1);
      await http.get('/admin/notification-deliveries?status=SALAH').set(auth(adminToken)).expect(400);
      await http.get('/admin/notification-deliveries').set(auth(w.token)).expect(403);

      await http.post(`/admin/notification-deliveries/${pushId}/retry`).set(auth(adminToken)).expect(409); // sudah terkirim
      await http.post('/admin/notification-deliveries/00000000-0000-4000-8000-000000000000/retry').set(auth(adminToken)).expect(404);
      await http.post(`/admin/notification-deliveries/${emailId}/retry`).set(auth(adminToken)).expect(200);
      expect(await one('SELECT status, attempts, last_error FROM notification_deliveries WHERE id=$1', [emailId])).toMatchObject({ status: 'PENDING', attempts: 0, last_error: null });

      await ds.query(`UPDATE notification_deliveries SET status='FAILED' WHERE id=$1`, [emailId]);
      const bulk = (await http.post('/admin/notification-deliveries/retry-failed').set(auth(adminToken)).expect(200)).body.data;
      expect(bulk.count).toBeGreaterThanOrEqual(1);
      expect((await one('SELECT status FROM notification_deliveries WHERE id=$1', [emailId])).status).toBe('PENDING');
    });
  });

  // ============================================================ RBAC database + CASL + audit
  describe('RBAC database, CASL, dan audit log', () => {
    it('seed: 4 role bawaan, katalog permission, dan admin pertama = SUPERADMIN', async () => {
      const roles = (await http.get('/roles').set(auth(adminToken)).expect(200)).body.data.items;
      expect(roles.map((r: { name: string }) => r.name).sort()).toEqual(['ADMIN', 'BIRO', 'SUPERADMIN', 'WISATAWAN']);
      expect(roles.every((r: { isSystem: boolean }) => r.isSystem)).toBe(true);
      expect((await http.get('/permissions').set(auth(adminToken)).expect(200)).body.data.items.length).toBeGreaterThanOrEqual(30);
      expect((await http.get('/permissions?subject=Rating').set(auth(adminToken)).expect(200)).body.data.items.map((p: { code: string }) => p.code)).toEqual(expect.arrayContaining(['rating.moderate', 'rating.reply', 'rating.create']));

      const mine = (await http.get('/me/permissions').set(auth(adminToken)).expect(200)).body.data;
      expect(mine.roles).toEqual(['SUPERADMIN']);
      expect(mine.permissions).toEqual(expect.arrayContaining(['role.manage', 'rbac.audit', 'refund.process']));
      const w = await newWisatawan();
      const tourist = (await http.get('/me/permissions').set(auth(w.token)).expect(200)).body.data;
      expect(tourist.permissions).toContain('booking.create');
      expect(tourist.permissions).not.toContain('role.manage');
    });

    it('seed idempotent: dijalankan ulang tidak menggandakan dan tidak menimpa perubahan manual', async () => {
      const count = async () => (await one(`SELECT (SELECT COUNT(*)::int FROM permissions) p, (SELECT COUNT(*)::int FROM roles) r, (SELECT COUNT(*)::int FROM role_permissions) rp`));
      const before = await count();
      // Admin biasa dicabut izin 'user.delete' secara manual, lalu seed dijalankan ulang
      const adminRole = (await one(`SELECT id FROM roles WHERE name='ADMIN'`)).id;
      await ds.query(`DELETE FROM role_permissions WHERE role_id=$1 AND permission_id=(SELECT id FROM permissions WHERE code='user.delete')`, [adminRole]);
      await svc.seeder.seed();
      const after = await count();
      expect(after.p).toBe(before.p);
      expect(after.r).toBe(before.r);
      expect(after.rp).toBe(before.rp - 1); // izin yang dicabut manual TIDAK dipasang ulang
      await ds.query(`INSERT INTO role_permissions (role_id, permission_id) SELECT $1, id FROM permissions WHERE code='user.delete'`, [adminRole]);
      svc.permissions.invalidate();
    });

    it('Admin biasa (role bawaan ADMIN): boleh kelola operasional, tetapi TIDAK boleh kelola role atau melihat audit', async () => {
      const a = await newAdmin('Admin Biasa');
      await http.get('/users').set(auth(a.token)).expect(200);
      await http.get('/admin/ratings').set(auth(a.token)).expect(200);
      await http.get('/roles').set(auth(a.token)).expect(200);
      await http.post('/roles').set(auth(a.token)).send({ name: 'COBA_ROLE', baseRole: 'ADMIN' }).expect(403);
      await http.get('/rbac/audit-logs').set(auth(a.token)).expect(403);
      await http.post(`/users/${a.id}/roles`).set(auth(a.token)).send({ roleId: (await one(`SELECT id FROM roles WHERE name='SUPERADMIN'`)).id }).expect(403); // tidak bisa menaikkan dirinya
    });

    it('role kustom: Admin Keuangan hanya punya izin keuangan; perubahan izin berlaku seketika; semua tercatat di audit', async () => {
      // validasi pembuatan
      await http.post('/roles').set(auth(adminToken)).send({ name: 'huruf kecil', baseRole: 'ADMIN' }).expect(400);
      await http.post('/roles').set(auth(adminToken)).send({ name: 'ADMIN_X', baseRole: 'ADMIN', permissionCodes: ['tidak.ada'] }).expect(400);
      const created = await http.post('/roles').set(auth(adminToken))
        .send({ name: 'admin_keuangan', description: 'Hanya urusan uang', baseRole: 'ADMIN', permissionCodes: ['refund.process', 'booking.view_all', 'dashboard.admin'] }).expect(201);
      const roleId = created.body.data.id as string;
      expect(created.body.data.name).toBe('ADMIN_KEUANGAN');
      await http.post('/roles').set(auth(adminToken)).send({ name: 'ADMIN_KEUANGAN', baseRole: 'ADMIN' }).expect(409);

      const fin = await newAdmin('Admin Keuangan');
      // salah jenis akun ditolak; role bawaan BIRO tidak bisa diberikan ke akun ADMIN
      await http.post(`/users/${fin.id}/roles`).set(auth(adminToken)).send({ roleId: (await one(`SELECT id FROM roles WHERE name='BIRO'`)).id }).expect(400);
      await http.post(`/users/${fin.id}/roles`).set(auth(adminToken)).send({ roleId }).expect(201);
      await http.post(`/users/${fin.id}/roles`).set(auth(adminToken)).send({ roleId }).expect(409); // dobel

      // hanya izin keuangan yang berlaku
      await http.get('/admin/bookings').set(auth(fin.token)).expect(200);
      await http.get('/dashboard/admin/summary').set(auth(fin.token)).expect(200);
      expect((await http.post('/admin/bookings/00000000-0000-4000-8000-000000000000/refund/auto').set(auth(fin.token)).expect(200)).body.data.outcome).toBe('SKIPPED');
      await http.get('/admin/ratings').set(auth(fin.token)).expect(403);
      await http.get('/users').set(auth(fin.token)).expect(403);
      await http.get('/roles').set(auth(fin.token)).expect(403);

      // menambah izin -> langsung berlaku
      const changed = (await http.patch(`/roles/${roleId}/permissions`).set(auth(adminToken))
        .send({ permissionCodes: ['refund.process', 'booking.view_all', 'dashboard.admin', 'rating.moderate'] }).expect(200)).body.data;
      expect(changed.added).toEqual(['rating.moderate']);
      expect(changed.removed).toEqual([]);
      await http.get('/admin/ratings').set(auth(fin.token)).expect(200);

      // mencabut izin -> langsung hilang
      await http.patch(`/roles/${roleId}/permissions`).set(auth(adminToken)).send({ permissionCodes: ['booking.view_all'] }).expect(200);
      await http.get('/admin/ratings').set(auth(fin.token)).expect(403);
      await http.get('/admin/bookings').set(auth(fin.token)).expect(200);

      // role dinonaktifkan -> pemegangnya tidak punya izin sama sekali (tidak jatuh ke ADMIN bawaan)
      await http.patch(`/roles/${roleId}`).set(auth(adminToken)).send({ isActive: false }).expect(200);
      await http.get('/admin/bookings').set(auth(fin.token)).expect(403);
      await http.patch(`/roles/${roleId}`).set(auth(adminToken)).send({ isActive: true }).expect(200);
      await http.get('/admin/bookings').set(auth(fin.token)).expect(200);

      // tidak bisa dihapus selagi dipakai; setelah dicabut baru bisa
      await http.delete(`/roles/${roleId}`).set(auth(adminToken)).expect(409);
      await http.delete(`/users/${fin.id}/roles/${roleId}`).set(auth(adminToken)).expect(200);
      expect((await http.get(`/users/${fin.id}/roles`).set(auth(adminToken)).expect(200)).body.data.usingDefaultRole).toBe(true);
      await http.delete(`/roles/${roleId}`).set(auth(adminToken)).expect(200);

      // audit log: urutan kejadian tercatat lengkap dengan pelakunya
      const audit = (await http.get(`/rbac/audit-logs?limit=50`).set(auth(adminToken)).expect(200)).body.data.items;
      const actions = audit.map((a: { action: string }) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['ROLE_CREATED', 'ROLE_ASSIGNED', 'PERMISSIONS_REPLACED', 'ROLE_UPDATED', 'ROLE_REVOKED', 'ROLE_DELETED']));
      const replaced = audit.find((a: { action: string; detail: { added: string[] } }) => a.action === 'PERMISSIONS_REPLACED' && a.detail.added?.includes('rating.moderate'));
      expect(replaced.actor.email).toBe(ADMIN_EMAIL);
      expect((await http.get('/rbac/audit-logs?action=ROLE_DELETED').set(auth(adminToken)).expect(200)).body.data.items.every((a: { action: string }) => a.action === 'ROLE_DELETED')).toBe(true);
    });

    it('pengaman: SUPERADMIN terakhir tidak bisa dicabut, izin SUPERADMIN tetap, role bawaan tidak bisa dihapus/dinonaktifkan', async () => {
      const superId = (await one(`SELECT id FROM roles WHERE name='SUPERADMIN'`)).id;
      const adminUser = (await one(`SELECT id FROM users WHERE email=$1`, [ADMIN_EMAIL])).id;
      const last = await http.delete(`/users/${adminUser}/roles/${superId}`).set(auth(adminToken)).expect(409);
      expect(last.body.message).toContain('terakhir');
      await http.patch(`/roles/${superId}/permissions`).set(auth(adminToken)).send({ permissionCodes: [] }).expect(409);
      await http.delete(`/roles/${superId}`).set(auth(adminToken)).expect(409);
      await http.patch(`/roles/${superId}`).set(auth(adminToken)).send({ isActive: false }).expect(409);
      const wis = (await one(`SELECT id FROM roles WHERE name='WISATAWAN'`)).id;
      await http.delete(`/roles/${wis}`).set(auth(adminToken)).expect(409);
      // masih bisa login/mengakses setelah semua percobaan itu
      await http.get('/roles').set(auth(adminToken)).expect(200);
    });

    it('aturan CASL bisa diubah dari API tanpa mengubah kode: izin rating.reply dicabut dari role BIRO -> Biro ditolak', async () => {
      const w = await newWisatawan();
      const tripId = await publishedTrip({ title: 'Trip CASL' });
      const bookingId = (await http.post('/bookings').set(auth(w.token)).send({ tripId, participantCount: 1 }).expect(201)).body.data.booking.id;
      await pay(w.token, bookingId);
      await svc.lifecycle.completeFinishedTrips(100, addDays(today, 80));
      await http.post(`/bookings/${bookingId}/rating`).set(auth(w.token)).send({ score: 5 }).expect(201);
      const ratingId = (await one('SELECT id FROM ratings WHERE booking_id=$1', [bookingId])).id;

      await http.patch(`/bureaus/me/ratings/${ratingId}/reply`).set(auth(biroToken)).send({ reply: 'Terima kasih' }).expect(200);

      const biroRole = (await one(`SELECT id FROM roles WHERE name='BIRO'`)).id;
      const current = (await http.get(`/roles/${biroRole}`).set(auth(adminToken)).expect(200)).body.data.permissions.map((p: { code: string }) => p.code) as string[];
      await http.patch(`/roles/${biroRole}/permissions`).set(auth(adminToken)).send({ permissionCodes: current.filter((c) => c !== 'rating.reply') }).expect(200);
      await http.patch(`/bureaus/me/ratings/${ratingId}/reply`).set(auth(biroToken)).send({ reply: 'Lagi' }).expect(403);

      await http.patch(`/roles/${biroRole}/permissions`).set(auth(adminToken)).send({ permissionCodes: current }).expect(200);
      await http.patch(`/bureaus/me/ratings/${ratingId}/reply`).set(auth(biroToken)).send({ reply: 'Lagi' }).expect(200);
    });
  });
});
